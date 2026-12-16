"""Read family catalogs without trusting their descriptions as font licenses."""

from collections import defaultdict
from dataclasses import dataclass, field
from hashlib import sha256, sha512
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen
import json
import os
import re
import tarfile
from base64 import b64encode
from io import BytesIO
from zipfile import ZipFile

EXTENSIONS = {".otf", ".ttf", ".woff2"}
SUPPORTED_SUBSETS = {"latin", "latin-ext", "chinese-simplified", "chinese-traditional", "chinese-hongkong", "zh-hans", "zh-hant"}
LICENSE_FILENAMES = {"ofl.txt", "license", "license.txt", "license.md", "apache.txt", "ufl.txt", "licence.txt"}


class OpenFontBundle:
    name = "openfont-manager"

    def __init__(self, archive):
        self.archive = archive

    def discover(self):
        with ZipFile(self.archive) as bundle:
            manifest = bundle.read("MANIFEST.txt").decode("utf-8-sig")
            origins = {}
            family = None
            for line in manifest.splitlines():
                if line and not line[0].isspace():
                    family = line.strip()
                elif family and line.strip().startswith("from https://"):
                    origins.setdefault(family, line.strip().removeprefix("from "))

            families = defaultdict(dict)
            for entry in bundle.namelist():
                parts = PurePosixPath(entry).parts
                if len(parts) == 3 and parts[0] == "fonts" and not entry.endswith("/"):
                    families[parts[1]][parts[2]] = entry

            for name, entries in sorted(families.items()):
                origin = origins.get(name, "https://openfont-manager.stoatworks-labs.com/")

                def load(entries=entries):
                    license_entry = next((path for filename, path in sorted(entries.items())
                                          if filename.casefold() in LICENSE_FILENAMES), None)
                    notice = next((path for filename, path in entries.items()
                                   if filename.casefold() in {"notice", "notice.txt"}), None)
                    faces = [[(filename, bundle.read(path))] for filename, path in sorted(entries.items())
                             if PurePosixPath(filename).suffix.casefold() in EXTENSIONS]
                    return FontFiles(faces, bundle.read(license_entry) if license_entry else None,
                                     notice=bundle.read(notice) if notice else None)

                yield FontCandidate(self.name, name, name, origin, load)


@dataclass
class FontCandidate:
    source: str
    key: str
    name: str
    origin: str
    load: object
    tags: list = field(default_factory=list)


@dataclass
class FontFiles:
    # A face may have several complementary source files, such as Fontsource subsets.
    faces: list
    license: bytes | None
    revision: str = ""
    names: list = field(default_factory=list)
    permission: dict | None = None
    notice: bytes | None = None


class SourceUnavailable(Exception):
    pass


class HttpCache:
    def __init__(self, directory):
        self.directory = directory
        self.directory.mkdir(parents=True, exist_ok=True)

    def read(self, url, immutable=False, identity=None):
        host = urlsplit(url).hostname
        key = sha256((identity or url).encode()).hexdigest()
        body_file = self.directory / (key + ".bin")
        header_file = self.directory / (key + ".etag")
        if immutable and body_file.exists():
            return body_file.read_bytes()
        headers = {"User-Agent": "LittleRituals-FontSync/1", "Accept": "*/*"}
        if host == "api.github.com":
            headers["Accept"] = "application/vnd.github+json"
            if token := os.environ.get("GITHUB_TOKEN"):
                headers["Authorization"] = f"Bearer {token}"
        if body_file.exists() and header_file.exists():
            headers["If-None-Match"] = header_file.read_text()
        try:
            with urlopen(Request(url, headers=headers), timeout=22) as response:
                payload = response.read(100_000_001)
                if len(payload) > 100_000_000:
                    raise SourceUnavailable("resource exceeds 100 MB")
                body_file.write_bytes(payload)
                header_file.unlink(missing_ok=True)
                if etag := response.headers.get("ETag"):
                    header_file.write_text(etag)
                return payload
        except HTTPError as error:
            if error.code == 304 and body_file.exists():
                return body_file.read_bytes()
            raise SourceUnavailable(f"{host}: HTTP {error.code}") from None
        except (URLError, TimeoutError, OSError) as error:
            raise SourceUnavailable(f"{host}: {getattr(error, 'reason', error)}") from None

    def json(self, url):
        return json.loads(self.read(url))


class GitHubTree:
    def __init__(self, http, repo, ref=None):
        self.http, self.repo = http, repo
        api = f"https://api.github.com/repos/{repo}"
        branch = ref or http.json(api)["default_branch"]
        commit = http.json(f"{api}/commits/{quote(branch, safe='')}")
        self.revision = commit["sha"]
        self.root_tree = commit["commit"]["tree"]["sha"]
        self.api = f"{api}/git/trees"
        self.origin = f"https://github.com/{repo}/tree/{self.revision}"
        self.blobs = {}

    def paths(self, root="", tree=None):
        ref = tree or self.root_tree
        if root and tree is None:
            top = self.http.json(f"{self.api}/{ref}")["tree"]
            ref = next((entry["sha"] for entry in top if entry["path"] == root and entry["type"] == "tree"), None)
            if ref is None:
                return
        response = self.http.json(f"{self.api}/{ref}?recursive=1")
        if response.get("truncated"):
            entries = self.http.json(f"{self.api}/{ref}")["tree"]
            for entry in entries:
                path = "/".join(filter(None, (root, entry["path"])))
                if entry["type"] == "tree":
                    yield from self.paths(path, entry["sha"])
                elif entry["type"] == "blob":
                    self.blobs[path] = entry["sha"]
                    yield path
            return
        for entry in response["tree"]:
            if entry["type"] == "blob":
                path = "/".join(filter(None, (root, entry["path"])))
                self.blobs[path] = entry["sha"]
                yield path

    def read(self, path):
        suffix = f"{self.repo}/{self.revision}/{quote(path)}"
        blob = self.blobs.get(path)
        identity = f"github:blob:{blob}" if blob else None
        data = self.http.read(f"https://raw.githubusercontent.com/{suffix}", immutable=True, identity=identity)
        if data.startswith(b"version https://git-lfs.github.com/spec/v1"):
            return self.http.read(f"https://media.githubusercontent.com/media/{suffix}", immutable=True)
        return data


def group_paths(paths, depth, extensions=EXTENSIONS):
    groups = defaultdict(list)
    for path in paths:
        name = PurePosixPath(path)
        if len(name.parts) > depth and name.suffix.lower() in extensions:
            groups["/".join(name.parts[:depth])].append(path)
    return groups


def candidate_from_tree(source, tree, key, files, license_path, names=None, permission=None, category=None):
    def load():
        license_text = tree.read(license_path) if license_path else None
        extra_names = []
        if names:
            extra_names.extend(names())
        return FontFiles([[(path, tree.read(path))] for path in sorted(files)] if license_text else [],
                         license_text, tree.revision, extra_names, permission)
    return FontCandidate(source, key, key.split("/")[-1], f"{tree.origin}/{key}", load, [category] if category else [])


class GoogleGitHubSource:
    name = "google-github"

    def __init__(self, http):
        self.http = http

    def discover(self):
        tree = GitHubTree(self.http, "google/fonts")
        for root in ("ofl", "apache", "ufl"):
            paths = set(tree.paths(root))
            for key, files in sorted(group_paths(paths, 2, {".ttf", ".otf"}).items()):
                direct = [path for path in files if str(PurePosixPath(path).parent) == key]
                files = direct or files
                license_path = next((f"{key}/{name}" for name in ("OFL.txt", "LICENSE.txt", "UFL.txt") if f"{key}/{name}" in paths), None)
                metadata = f"{key}/METADATA.pb"
                if metadata not in paths:
                    continue
                # This source declares script subsets per family. Actual cmap inspection is still required.
                info = tree.read(metadata).decode("utf-8")
                if not (set(re.findall(r'subsets: "([^"]+)"', info)) & SUPPORTED_SUBSETS):
                    continue
                name = next(iter(re.findall(r'^name: "([^"]+)"', info, re.M)), key.split("/")[-1])
                genre = next(iter(re.findall(r'^category: "([^"]+)"', info, re.M)), "")
                candidate = candidate_from_tree(self.name, tree, key, files, license_path, category=genre)
                candidate.name = name
                yield candidate


class GoogleDeveloperSource:
    name = "google-developer"

    def __init__(self, http):
        self.http = http

    def discover(self):
        key = os.environ.get("GOOGLE_FONTS_API_KEY")
        if not key:
            raise SourceUnavailable("GOOGLE_FONTS_API_KEY is not configured")
        query = urlencode({"key": key, "capability": "VF"})
        catalog = self.http.json("https://www.googleapis.com/webfonts/v1/webfonts?" + query)
        repository = GitHubTree(self.http, "google/fonts")
        for item in catalog["items"]:
            if not set(item.get("subsets", [])) & SUPPORTED_SUBSETS:
                continue
            name = item["family"]

            def load(item=item):
                name = item["family"]
                stem = re.sub(r"[^a-z0-9]", "", name.casefold())
                for directory, filename in (("ofl", "OFL.txt"), ("apache", "LICENSE.txt"), ("ufl", "UFL.txt")):
                    prefix = f"{directory}/{stem}"
                    try:
                        metadata = repository.read(f"{prefix}/METADATA.pb").decode()
                        match = re.search(r'^name: "([^"]+)"', metadata, re.M)
                        if not match or match.group(1) != name:
                            continue
                        evidence = repository.read(f"{prefix}/{filename}")
                    except SourceUnavailable as error:
                        if "HTTP 404" not in str(error):
                            raise
                        continue
                    urls = list(dict.fromkeys(item.get("files", {}).values()))
                    files = [[(PurePosixPath(urlsplit(url).path).name, self.http.read(url, immutable=True))]
                             for url in urls if urlsplit(url).scheme == "https" and urlsplit(url).hostname == "fonts.gstatic.com"]
                    return FontFiles(files, evidence, item.get("version", ""), [name])
                return FontFiles([], None, item.get("version", ""), [name])

            yield FontCandidate(self.name, name, name, "https://fonts.google.com/specimen/" + quote(name), load, [item.get("category", "")])


class Fontsource:
    name = "fontsource"

    def __init__(self, http):
        self.http = http

    def discover(self):
        for item in self.http.json("https://api.fontsource.org/v1/fonts"):
            if not set(item.get("subsets", [])) & SUPPORTED_SUBSETS:
                continue
            font_id = item["id"]
            yield FontCandidate(self.name, font_id, item["family"], f"https://fontsource.org/fonts/{font_id}",
                                lambda item=item: self.load(item), [item.get("category", "")])

    def load(self, item):
        font_id = item["id"]
        scope = "@fontsource-variable" if item.get("variable") else "@fontsource"
        metadata = self.http.json(f"https://registry.npmjs.org/{scope}%2F{quote(font_id, safe='')}/latest")
        tarball = metadata["dist"]["tarball"]
        if urlsplit(tarball).hostname != "registry.npmjs.org":
            raise SourceUnavailable("unexpected Fontsource tarball host")
        payload = self.http.read(tarball, immutable=True)
        integrity = "sha512-" + b64encode(sha512(payload).digest()).decode()
        if integrity != metadata["dist"].get("integrity"):
            raise SourceUnavailable("Fontsource package integrity does not match the registry")
        faces = defaultdict(list)
        license_text = None
        with tarfile.open(fileobj=BytesIO(payload), mode="r:gz") as archive:
            for member in archive:
                path = PurePosixPath(member.name)
                if not member.isfile():
                    continue
                if len(path.parts) == 2 and path.name.lower() in LICENSE_FILENAMES:
                    license_text = archive.extractfile(member).read()
                # Fontsource ships differently normalized filenames between package generations.
                if len(path.parts) == 3 and path.parts[1] == "files" and path.suffix == ".woff2":
                    variant = re.search(r"-(\d+|wght)-(normal|italic|oblique)\.woff2$", path.name)
                    if variant:
                        faces[variant.groups()].append((path.name, archive.extractfile(member).read()))
        return FontFiles(list(faces.values()), license_text, metadata["version"], [item["family"]])


class ChineseWebfontSource:
    name = "chinese-webfont"

    def __init__(self, http):
        self.http = http

    def discover(self):
        tree = GitHubTree(self.http, "KonghaYao/chinese-free-web-font-storage")
        paths = set(tree.paths("packages"))
        for key, files in sorted(group_paths(paths, 2).items()):
            paths_in_family = [path for path in paths if path.startswith(key + "/")]
            license_path = next((path for path in sorted(paths_in_family)
                                 if PurePosixPath(path).name.lower() in LICENSE_FILENAMES), None)
            yield candidate_from_tree(self.name, tree, key, files, license_path)


class WindfontsSource:
    name = "windfonts"

    def __init__(self, http):
        self.http = http

    def discover(self):
        fonts = GitHubTree(self.http, "Windfonts/font-packages")
        licenses = GitHubTree(self.http, "Windfonts/font-licenses")
        packages = set(fonts.paths("fonts"))
        evidence = set(licenses.paths("licenses"))
        license_dirs = {PurePosixPath(item).parent.name.casefold(): PurePosixPath(item).parent
                        for item in evidence if item.endswith("/license-info.json")}
        try:
            aliases = json.loads(licenses.read("data/dir-aliases.json"))
            if isinstance(aliases, dict):
                aliases = aliases.get("aliases", [])
            for alias in aliases:
                previous = next((alias.get(key) for key in ("previous", "from", "legacy", "directory") if alias.get(key)), "")
                canonical = str(alias.get("canonical") or "").casefold()
                if previous.casefold() in license_dirs and canonical:
                    license_dirs.setdefault(canonical, license_dirs[previous.casefold()])
        except SourceUnavailable:
            pass
        for key, files in sorted(group_paths(packages, 2).items()):
            stem = PurePosixPath(key).name.casefold()
            directory = license_dirs.get(stem)

            def load(files=files, directory=directory):
                if not directory:
                    return FontFiles([], None)
                info = json.loads(licenses.read(str(directory / "license-info.json")))
                original = str(directory / "LICENSE")
                text = licenses.read(original) if original in evidence else None
                permission = {field: info.get(field) for field in ("commercial", "modification", "distribution", "embedding", "webUse")}
                names = [value for key in ("name", "displayName", "familyName") if isinstance(value := info.get(key), str)]
                return FontFiles([[(file, fonts.read(file))] for file in sorted(files)] if text else [], text, fonts.revision, names, permission)

            yield FontCandidate(self.name, key, PurePosixPath(key).name, f"{fonts.origin}/{key}", load)


class MaokenSource:
    name = "maoken"

    def __init__(self, http):
        self.http = http

    def discover(self):
        page = 1
        while True:
            repos = self.http.json(f"https://api.github.com/orgs/maoken-fonts/repos?per_page=100&page={page}")
            for repo in repos:
                if repo["name"] in {".github", "maoken-fonts.github.io"}:
                    continue
                tree = GitHubTree(self.http, repo["full_name"], repo["default_branch"])
                paths = set(tree.paths())
                files = [path for path in sorted(paths) if PurePosixPath(path).suffix.lower() in {".otf", ".ttf"}]
                license_path = next((path for path in sorted(paths)
                                     if "/" not in path and PurePosixPath(path).name.lower() in LICENSE_FILENAMES), None)
                yield candidate_from_tree(self.name, tree, repo["name"], files, license_path)
            if len(repos) < 100:
                return
            page += 1


class LocalSource:
    name = "local"

    def __init__(self, directory):
        self.directory = directory

    def discover(self):
        for folder in sorted(path for path in self.directory.iterdir() if path.is_dir()):
            origins = folder / "source.txt"
            origin = origins.read_text().strip() if origins.is_file() else ""
            if not origin.startswith("https://"):
                raise SourceUnavailable(f"public source URL missing in {folder.name}/source.txt")

            def load(folder=folder):
                license_path = next((path for path in sorted(folder.iterdir()) if path.name.lower() in LICENSE_FILENAMES), None)
                faces = [[(path.name, path.read_bytes())] for path in sorted(folder.iterdir()) if path.suffix.lower() in EXTENSIONS]
                aliases = folder / "names.txt"
                names = aliases.read_text().splitlines() if aliases.is_file() else []
                return FontFiles(faces, license_path.read_bytes() if license_path else None, names=names)

            yield FontCandidate(self.name, folder.name, folder.name, origin, load)
