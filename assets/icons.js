export const ICON_PATHS = {
  hd: "M3 5h18v14H3zM6 9v6M10 9v6M6 12h4M14 9v6h2a3 3 0 0 0 0-6z",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  keyboard: "M3 6h18v12H3zM6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 15h10",
  next: "m5 5 10 7-10 7zM19 5v14",
  volume: "M4 9h4l5-4v14l-5-4H4zM16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12",
  speed: "M4 17a9 9 0 1 1 16 0M12 14l5-6M5 17h14",
  loop: "m17 2 4 4-4 4M3 11V8a2 2 0 0 1 2-2h16M7 22l-4-4 4-4m14-1v3a2 2 0 0 1-2 2H3",
  seek: "M3 12h18M7 8v8M17 10v4",
  fullscreen: "M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6",
  stories: "M3 4h7a2 2 0 0 1 2 2v15a3 3 0 0 0-3-2H3zm18 0h-7a2 2 0 0 0-2 2v15a3 3 0 0 1 3-2h6z",
  corner: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM17 15h.01"
};

export function createIconElement(name, size = 20) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICON_PATHS[name] ?? "");
  svg.appendChild(path);
  return svg;
}

export function createBrandGlyph(size = 20) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  const tri = document.createElementNS(ns, "polygon");
  tri.setAttribute("points", "9,6 17,10.5 9,15");
  tri.setAttribute("fill", "#fafafa");

  const track = document.createElementNS(ns, "rect");
  track.setAttribute("x", "5");
  track.setAttribute("y", "18");
  track.setAttribute("width", "14");
  track.setAttribute("height", "2");
  track.setAttribute("rx", "1");
  track.setAttribute("fill", "#52525b");

  const active = document.createElementNS(ns, "rect");
  active.setAttribute("x", "5");
  active.setAttribute("y", "18");
  active.setAttribute("width", "9");
  active.setAttribute("height", "2");
  active.setAttribute("rx", "1");
  active.setAttribute("fill", "#38bdf8");

  const knob = document.createElementNS(ns, "circle");
  knob.setAttribute("cx", "14");
  knob.setAttribute("cy", "19");
  knob.setAttribute("r", "1.7");
  knob.setAttribute("fill", "#fafafa");

  svg.append(tri, track, active, knob);
  return svg;
}
