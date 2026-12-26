// Shared navigation behavior only; no network requests or persistent state.
const nav = document.querySelector(".console-nav");
if (nav) {
  const narrowNavigation = matchMedia("(max-width: 900px)");
  function alignNavigation() {
    const current = nav.querySelector("[aria-current=page]");
    if (!current) return;
    nav.scrollLeft = narrowNavigation.matches
      ? current.offsetLeft - nav.offsetLeft
      : 0;
  }
  narrowNavigation.addEventListener("change", alignNavigation);
  alignNavigation();
}
