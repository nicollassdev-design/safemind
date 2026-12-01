// Avisos em qualquer página logada: janela de aviso (toast), contadores e lembretes de consulta.
import { currentUser } from "./auth-helpers.js";
import { watchConversations, isUnread, ms, otherParty } from "../data/chat-data.js";
import { watchAppointments, MODE_LABEL } from "../data/appointments-data.js";
import { avatarEl } from "./avatar.js";

const REMINDED_KEY = "safemind-reminded";
const when = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const hour = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

const user = await currentUser();
if (user) start(user);

function start(me) {
  const seen = new Map(); // conversa -> última mensagem já avisada
  let unreadMessages = 0;
  let newAppointments = 0;
  let appointments = [];

  const region = document.createElement("div");
  region.className = "toast-region";
  region.setAttribute("role", "region");
  region.setAttribute("aria-label", "Notificações");
  region.setAttribute("aria-live", "polite");
  document.body.append(region);

  const baseTitle = document.title;
  function paint() {
    const total = unreadMessages + newAppointments;
    const set = (selector, count, label) =>
      document.querySelectorAll(selector).forEach((badge) => {
        badge.hidden = count === 0;
        badge.textContent = count > 9 ? "9+" : String(count);
        badge.setAttribute("aria-label", `${count} ${label}`);
      });
    set("[data-msg-badge]", unreadMessages, "mensagens não lidas");
    set("[data-notif-badge]", total, "notificações novas");
    document.title = total ? `(${total}) ${baseTitle}` : baseTitle;
  }
  document.addEventListener("safemind:badges-mounted", paint);

  function toast({ href, name, photo, title, text, kind = "message", tag }) {
    const item = document.createElement("div");
    item.className = "toast" + (kind === "appointment" ? " toast--appointment" : "");
    item.setAttribute("role", "status");
    const open = document.createElement("a");
    open.className = "toast__body";
    open.href = href;
    const copy = document.createElement("span");
    copy.className = "toast__copy";
    const strong = document.createElement("strong");
    strong.textContent = title;
    const preview = document.createElement("span");
    preview.textContent = text;
    copy.append(strong, preview);
    open.append(avatarEl(name, photo || "", "md"), copy);
    const close = document.createElement("button");
    close.type = "button";
    close.className = "toast__close";
    close.setAttribute("aria-label", "Fechar aviso");
    close.textContent = "×";
    const remove = () => item.remove();
    close.addEventListener("click", remove);
    item.append(open, close);
    region.append(item);
    while (region.children.length > 3) region.firstElementChild.remove();
    setTimeout(remove, kind === "appointment" ? 14000 : 9000);

    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      try {
        const n = new Notification(title, { body: text, tag });
        n.onclick = () => {
          window.focus();
          location.href = href;
        };
      } catch {}
    }
  }

  /* ----- Mensagens ----- */
  watchConversations(me.uid, {
    onList(list) {
      unreadMessages = list.filter((c) => isUnread(c, me.uid)).length;
      paint();
    },
    async onChange({ type, conversation }, { initial }) {
      const stamp = ms(conversation.lastMessageAt);
      if (initial) {
        seen.set(conversation.id, stamp);
        return;
      }
      if (type === "removed" || conversation.lastSenderId === me.uid) return;
      if (stamp <= (seen.get(conversation.id) || 0)) return;
      seen.set(conversation.id, stamp);
      if (window.safemindActiveChat === conversation.id && !document.hidden) return;
      const who = await otherParty(conversation, me.uid);
      toast({
        href: `mensagens.html?c=${encodeURIComponent(conversation.id)}`,
        name: who.name,
        photo: who.photo,
        title: `Nova mensagem de ${who.name}`,
        text: conversation.lastMessage || "",
        tag: conversation.id,
      });
    },
  });

  /* ----- Consultas ----- */
  const reminded = (() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(REMINDED_KEY) || "[]"));
    } catch {
      return new Set();
    }
  })();
  const remember = (key) => {
    reminded.add(key);
    try {
      localStorage.setItem(REMINDED_KEY, JSON.stringify([...reminded].slice(-200)));
    } catch {}
  };
  const otherName = (a) => (a.patientId === me.uid ? a.professionalName : a.patientName);

  function checkReminders() {
    for (const a of appointments) {
      if (a.status !== "scheduled") continue;
      const diff = a.startsAt - Date.now();
      if (diff <= 0 || diff > 61 * 60000) continue;
      const tag = diff <= 10 * 60000 ? "10" : "60";
      const key = `${a.id}:${a.startsAt}:${tag}`;
      if (reminded.has(key)) continue;
      remember(key);
      if (tag === "10") remember(`${a.id}:${a.startsAt}:60`);
      toast({
        href: "notificacoes.html#consultas",
        name: otherName(a),
        title: tag === "10" ? "Sua consulta começa em instantes" : "Lembrete: consulta em cerca de 1 hora",
        text: `${hour.format(a.startsAt)} com ${otherName(a)} · ${MODE_LABEL[a.mode] || ""}`,
        kind: "appointment",
        tag: key,
      });
    }
  }
  setInterval(checkReminders, 30000);

  watchAppointments(me.uid, {
    onList(list) {
      appointments = list;
      newAppointments = list.filter(
        (a) => a.patientId === me.uid && a.status === "scheduled" && a.patientSeenAt == null && a.startsAt > Date.now(),
      ).length;
      paint();
      checkReminders();
    },
    onChange({ type, appointment: a }, { initial }) {
      if (initial || type === "removed" || a.patientId !== me.uid) return;
      // Só o paciente recebe aviso de consulta nova, alterada ou cancelada pelo psicólogo.
      if (a.patientSeenAt != null) return;
      const cancelled = a.status === "cancelled";
      toast({
        href: "notificacoes.html#consultas",
        name: a.professionalName,
        title: cancelled
          ? "Consulta cancelada"
          : type === "added"
            ? "Nova consulta marcada"
            : "Consulta atualizada",
        text: `${a.professionalName} · ${when.format(a.startsAt)}`,
        kind: "appointment",
        tag: `${a.id}:${a.updatedAt}`,
      });
    },
  });
}
