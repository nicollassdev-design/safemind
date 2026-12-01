import { currentUser } from "../shared/auth-helpers.js";
import { getProfessional } from "../data/firestore-data.js";
import { watchAppointments, markAppointmentSeen, MODE_LABEL } from "../data/appointments-data.js";
import { watchConversations, isUnread, ms, otherParty } from "../data/chat-data.js";
import { avatarEl } from "../shared/avatar.js";

const $ = (id) => document.getElementById(id);
const user = await currentUser();
if (!user) {
  location.replace("login.html?next=notificacoes.html");
  await new Promise(() => {});
}
let professional = null;
try {
  professional = await getProfessional(user.uid);
} catch {}
$("back-link").href = professional ? "psicologo.html" : "paciente.html";

const dayFmt = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
const hourFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function relative(startsAt) {
  const diff = startsAt - Date.now();
  if (diff <= 0) return "em andamento ou já começou";
  const min = Math.round(diff / 60000);
  if (min < 60) return `começa em ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `começa em ${h} h`;
  const days = Math.round(h / 24);
  return days === 1 ? "amanhã" : `em ${days} dias`;
}

const isPatient = (a) => a.patientId === user.uid;

function card(a) {
  const mine = isPatient(a);
  const name = mine ? a.professionalName : a.patientName;
  const cancelled = a.status === "cancelled";
  const item = el("article", "appt-card" + (cancelled ? " appt-card--cancelled" : ""));
  const whenBox = el("div", "appt-card__when");
  whenBox.append(el("strong", "", hourFmt.format(a.startsAt)), el("span", "", dayFmt.format(a.startsAt)));
  const who = el("div", "appt-card__who");
  who.append(avatarEl(name, "", "sm"), el("strong", "", `Consulta com ${name}`));
  if (mine && !cancelled && a.patientSeenAt == null) who.append(el("span", "tag tag--new", "Nova"));
  if (cancelled) who.append(el("span", "tag", "Cancelada"));
  const meta = el(
    "p",
    "appt-card__meta",
    `${MODE_LABEL[a.mode] || a.mode} · ${a.duration} min` + (!cancelled && a.startsAt > Date.now() ? ` · ${relative(a.startsAt)}` : ""),
  );
  const copy = el("div", "appt-card__copy");
  copy.append(who, meta);
  if (a.note) copy.append(el("p", "appt-card__note", a.note));
  item.append(whenBox, copy);
  if (!cancelled && a.mode === "video" && /^https:\/\/\S+$/.test(a.link || "")) {
    const join = el("a", "btn btn--dark btn--sm", "Entrar na chamada");
    join.href = a.link;
    join.target = "_blank";
    join.rel = "noopener noreferrer";
    item.append(join);
  }
  return item;
}

let appointments = [];
function renderAppointments() {
  const cutoff = Date.now() - 60 * 60000;
  const upcoming = appointments.filter((a) => a.status === "scheduled" && a.startsAt >= cutoff);
  const past = appointments
    .filter((a) => !(a.status === "scheduled" && a.startsAt >= cutoff))
    .sort((a, b) => b.startsAt - a.startsAt)
    .slice(0, 10);
  $("appointments-upcoming").replaceChildren(
    ...(upcoming.length
      ? upcoming.map(card)
      : [el("p", "settings-hint", professional
          ? "Nenhuma consulta marcada. Marque na sua agenda, com um paciente dos seus chats."
          : "Você não tem consultas marcadas. Quando um profissional marcar uma consulta, ela aparece aqui e você recebe um aviso.")]),
  );
  $("appointments-past-wrap").hidden = past.length === 0;
  $("appointments-past").replaceChildren(...past.map(card));
  const fresh = appointments.filter((a) => isPatient(a) && a.status === "scheduled" && a.patientSeenAt == null && a.startsAt > Date.now()).length;
  const badge = $("count-consultas");
  badge.hidden = fresh === 0;
  badge.textContent = String(fresh);
}

// Abrir a aba Consultas marca as novas como vistas (o contador some).
let marking = false;
async function markSeen() {
  if (marking || $("tab-consultas").getAttribute("aria-selected") !== "true") return;
  const unseen = appointments.filter((a) => isPatient(a) && a.patientSeenAt == null);
  if (!unseen.length) return;
  marking = true;
  try {
    await Promise.all(unseen.map((a) => markAppointmentSeen(a.id)));
  } catch (error) {
    console.error("Firestore:", error.code);
  }
  marking = false;
}

let conversations = [];
async function renderMessages() {
  const unread = conversations.filter((c) => isUnread(c, user.uid));
  const badge = $("count-mensagens");
  badge.hidden = unread.length === 0;
  badge.textContent = String(unread.length);
  const rows = await Promise.all(
    unread.map(async (c) => {
      const who = await otherParty(c, user.uid);
      const link = el("a", "chat-item");
      link.href = `mensagens.html?c=${encodeURIComponent(c.id)}`;
      const copy = el("span", "chat-item__copy");
      copy.append(el("strong", "", who.name), el("span", "chat-item__preview", c.lastMessage || ""));
      const meta = el("span", "chat-item__meta", hourFmt.format(ms(c.lastMessageAt)));
      meta.append(el("span", "chat-item__dot"));
      link.append(avatarEl(who.name, who.photo, "md"), copy, meta);
      return link;
    }),
  );
  $("messages-unread").replaceChildren(
    ...(rows.length
      ? rows
      : [el("p", "settings-hint", "Nenhuma mensagem nova. Veja todas as conversas em Mensagens.")]),
  );
}

/* ---------- Abas ---------- */
function selectTab(name) {
  for (const id of ["consultas", "mensagens"]) {
    const selected = id === name;
    $(`tab-${id}`).setAttribute("aria-selected", String(selected));
    $(`tab-${id}`).tabIndex = selected ? 0 : -1;
    $(`panel-${id}`).hidden = !selected;
  }
  history.replaceState(null, "", `#${name}`);
  if (name === "consultas") markSeen();
}
$("tab-consultas").addEventListener("click", () => selectTab("consultas"));
$("tab-mensagens").addEventListener("click", () => selectTab("mensagens"));
document.querySelector(".tabs").addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  const next = $("tab-consultas").getAttribute("aria-selected") === "true" ? "mensagens" : "consultas";
  selectTab(next);
  $(`tab-${next}`).focus();
});

let ready = { a: false, c: false };
function reveal() {
  if (!(ready.a && ready.c)) return;
  document.documentElement.classList.remove("auth-pending");
  $("notif-app").hidden = false;
}

watchAppointments(user.uid, {
  onList(list, state) {
    appointments = list;
    renderAppointments();
    markSeen();
    if (state.ready) {
      ready.a = true;
      reveal();
    }
  },
});
watchConversations(user.uid, {
  onList(list, state) {
    conversations = list;
    renderMessages();
    if (state.ready) {
      ready.c = true;
      reveal();
    }
  },
});
selectTab(location.hash === "#mensagens" ? "mensagens" : "consultas");
setInterval(renderAppointments, 60000);
