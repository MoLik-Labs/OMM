import { defineRouteMiddleware, type StarlightRouteData } from '@astrojs/starlight/route-data';

type SidebarEntry = StarlightRouteData['sidebar'][number];

// Field-guide section shortcuts must still point at the localized overview
// when the sidebar is rendered on a separate tutorial page. Clone the entries:
// Starlight may share generated sidebar data between routes during a build.
export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const home = route.siteTitleHref;
  function localize(entry: SidebarEntry): SidebarEntry {
    if (entry.type === 'group') return { ...entry, entries: entry.entries.map(localize) };
    return entry.href.startsWith('#') ? { ...entry, href: `${home}${entry.href}` } : entry;
  }
  route.sidebar = route.sidebar.map(localize);
});
