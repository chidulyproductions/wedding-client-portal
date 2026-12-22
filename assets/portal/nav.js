// The menu across the top of every signed-in portal page. Links follow the
// wedding's stage and the person's role, not what each page holds: a quoted
// couple sees Booking, a booked one also sees Music and Setup. A planner sees the same, plus Setup while quoted (they often join
// before the booking is final; since 2026-12-18 they also handle Booking,
// docs/designs/planner-access.md). Anything else (closed, or a stage or role
// this code doesn't know yet) gets Home only, so something new never exposes a
// section by accident.
const SECTIONS = [
  { key: "home", label: "Home", path: "/home" },
  { key: "booking", label: "Booking", path: "/booking", couple: ["quoted", "booked"], planner: ["quoted", "booked"] },
  // Hidden from everyone for now: a checklist reads as homework, and an empty
  // song choice on the Music page is cue enough (Chris, 2026-12-22). To bring it
  // back, put ["booked"] in both lists; the page, data and admin side still work.
  { key: "todos", label: "To-dos", path: "/todos", couple: [], planner: [] },
  { key: "music", label: "Music", couple: ["booked"], planner: ["booked"] },
  { key: "setup", label: "Setup", path: "/setup", couple: ["booked"], planner: ["quoted", "booked"] },
];

// May someone with this role open this section at this stage? A row without a
// role (Chris's preview) is the couple's view. openMusic is set only in Chris's
// preview of a switched-off wedding (previewWedding in session.js).
export function sectionAllowed({ stage, role = "couple", openMusic = false }, key) {
  if (key === "home" || (key === "music" && openMusic)) return true;
  const s = SECTIONS.find((x) => x.key === key);
  const stages = s && (role === "couple" ? s.couple : role === "planner" ? s.planner : null);
  return !!stages && stages.includes(stage);
}

// weddingId is set only when the person has more than one wedding, so each
// page opens the same one. The music page picks its wedding by name and date.
export function navItems({ stage, role = "couple", openMusic = false, current, weddingId = null, music = null }) {
  const w = weddingId ? `?w=${encodeURIComponent(weddingId)}` : "";
  const items = [];
  for (const s of SECTIONS) {
    if (!sectionAllowed({ stage, role, openMusic }, s.key)) continue;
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
    role: wedding.role,
    openMusic: wedding.open_music,
    current,
    weddingId: weddingParam({ wedding, weddings, preview }),
    music: { name: wedding.name, date: wedding.wedding_date },
  });
}

// What every portal page calls once it knows the wedding.
export function mountNav(nav, opts) {
  if (nav) renderNav(nav, navFor(opts));
}

export function homeUrl(weddingId = null) {
  return "/home" + (weddingId ? `?w=${encodeURIComponent(weddingId)}` : "");
}

// Where to send someone who may not open this section, or null if they may.
export function guardTarget(wedding, key, weddingId = null) {
  return sectionAllowed({ stage: wedding.stage, role: wedding.role }, key) ? null : homeUrl(weddingId);
}

// For pages someone may not open at this stage: send them
// Home instead of showing an empty page. Returns false when it redirected.
export function guardSection(wedding, key, weddingId = null) {
  const target = guardTarget(wedding, key, weddingId);
  if (target) location.replace(target);
  return !target;
}
