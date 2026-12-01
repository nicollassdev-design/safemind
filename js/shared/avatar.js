export function initials(name) {
  return String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

// size: "sm" | "md" | "lg" | "xl"
export function avatarEl(name, photo, size = "md") {
  const el = document.createElement("span");
  el.className = `avatar avatar--${size}`;
  el.setAttribute("aria-hidden", "true");
  if (photo && String(photo).startsWith("data:image/")) {
    const img = document.createElement("img");
    img.alt = "";
    img.src = photo;
    el.append(img);
  } else {
    el.textContent = initials(name) || "?";
  }
  return el;
}
