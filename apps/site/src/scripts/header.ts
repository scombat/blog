// Typed role under the prompt, and the mobile menu panel.
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function typeRoles(el: HTMLElement, roles: string[]) {
  const out = el.querySelector<HTMLElement>(".typed");
  if (!out || roles.length === 0) return;
  if (reduced()) {
    el.classList.add("static");
    out.textContent = roles.join(" · ");
    return;
  }
  let ri = 0;
  let ci = 0;
  let deleting = false;
  const tick = () => {
    const word = roles[ri] ?? "";
    if (!deleting) {
      ci++;
      if (ci > word.length) {
        deleting = true;
        setTimeout(tick, 1600);
        return;
      }
    } else {
      ci--;
      if (ci === 0) {
        deleting = false;
        ri = (ri + 1) % roles.length;
      }
    }
    out.textContent = word.slice(0, ci);
    setTimeout(tick, deleting ? 40 : 85);
  };
  out.textContent = "";
  tick();
}

export function initHeader() {
  const role = document.querySelector<HTMLElement>(".role[data-roles]");
  if (role)
    typeRoles(role, JSON.parse(role.dataset["roles"] ?? "[]") as string[]);

  const header = document.querySelector<HTMLElement>("[data-header]");
  const btn = document.querySelector<HTMLButtonElement>("[data-menu]");
  if (!header || !btn) return;
  const setOpen = (open: boolean) => {
    header.classList.toggle("open", open);
    btn.setAttribute("aria-expanded", String(open));
  };
  btn.addEventListener("click", () =>
    setOpen(!header.classList.contains("open")),
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && header.classList.contains("open")) {
      setOpen(false);
      btn.focus();
    }
  });
}
