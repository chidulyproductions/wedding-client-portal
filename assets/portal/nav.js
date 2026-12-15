// The menu across the top of every signed-in portal page. Links follow the
// wedding's stage, not what each page holds: a quoted couple sees Estimates and
// Payments, a booked one also sees To-dos and Music. Anything else (closed, or a
// stage this code doesn't know yet) gets Home only, so a new stage never
// exposes a section by accident.
const SECTIONS = [
  { key: "home", label: "Home", path: "/home", stages: ["quoted", "booked"] },
  { key: "estimates", label: "Estimates", path: "/estimates", stages: ["quoted", "booked"] },
  { key: "money", label: "Payments", path: "/money", stages: ["quoted", "booked"] },
  { key: "todos", label: "To-dos", path: "/todos", stages: ["booked"] },
  { key: "music", label: "Music", stages: ["booked"] },
];

// weddingId is set only when the person has more than one wedding, so each
// page opens the same one. The music page picks its wedding by name and date.
export function navItems({ stage, current, weddingId = null, music = null }) {
  const w = weddingId ? `?w=${encodeURIComponent(weddingId)}` : "";
  const items = [];
  for (const s of SECTIONS) {
    if (s.key !== "home" && !s.stages.includes(stage)) continue;
    let href;
    if (s.key === "music") {
      if (!music || !music.name || !music.date) continue;
      href = `/music?name=${encodeURIComponent(music.name)}&date=${encodeURIComponent(music.date)}`;
    } else {
      href = s.path + w;
    }
    items.push({ key: s.key, label: s.label, href, current: s.key === current });
  }
  return items;
}

// Fills an existing <nav> with the links. DOM methods only: names come from
// the database and must never reach markup.
export function renderNav(nav, items) {
  nav.replaceChildren();
  for (const item of items) {
    const a = document.createElement("a");
    a.href = item.href;
    a.textContent = item.label;
    if (item.current) a.setAttribute("aria-current", "page");
    nav.append(a);
  }
}

// The menu for a row from my_weddings(). Only someone with more than one
// wedding needs ?w=; everyone else keeps plain addresses.
// The wedding id goes in links only when the page can't work it out alone:
// someone with several weddings, or Chris previewing one he isn't a member of.
export function weddingParam({ wedding, weddings, preview = false }) {
  return weddings.length > 1 || preview ? wedding.client_id : null;
}

export function navFor({ wedding, weddings, current, preview = false }) {
  return navItems({
    stage: wedding.stage,
    current,
    weddingId: weddingParam({ wedding, weddings, preview }),
    music: { name: wedding.name, date: wedding.wedding_date },
  });
}

// What every portal page calls once it knows the wedding.
export function mountNav(nav, opts) {
  if (nav) renderNav(nav, navFor(opts));
}
