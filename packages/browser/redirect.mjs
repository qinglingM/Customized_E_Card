const dest = new URL('../calendar/', location.href);
dest.search = location.search;
if (location.hash === '#year') dest.searchParams.set('edit','calendar-seasons');
location.replace(dest);
