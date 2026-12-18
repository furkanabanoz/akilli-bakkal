(() => {
  let savedTheme;
  try {
    savedTheme = window.localStorage.getItem("akilli-bakkal-theme");
  } catch {
    // Storage may be unavailable; retain the system preference as a fallback.
  }
  const useDarkTheme =
    savedTheme === "dark" ||
    (savedTheme !== "light" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", useDarkTheme);
})();
