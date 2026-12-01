import { currentUser } from "../shared/auth-helpers.js";
import { getProfessional, loadUserDoc } from "../data/firestore-data.js";
import { db } from "../firebase/firebase-init.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  convoId,
  ms,
  isUnread,
  watchConversations,
  watchMessages,
  sendMessage,
  markRead,
  otherParty,
  updateShare,
  professionalProfile,
  deleteConversation,
} from "../data/chat-data.js";
import { avatarEl } from "../shared/avatar.js";
import { pickQuizAnswers, describeQuiz } from "../data/patient-quiz-data.js";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const params = new URLSearchParams(location.search);

const user = await currentUser();
if (!user) {
  location.replace("login.html?next=mensagens.html");
  await new Promise(() => {});
}

let myProfessional = null;
let myDoc = null;
try {
  [myProfessional, myDoc] = await Promise.all([getProfessional(user.uid), loadUserDoc(user.uid)]);
} catch (error) {
  console.error("Firestore:", error.code);
}
$("back-link").href = myProfessional ? "psicologo.html" : "paciente.html";

// Dados do paciente que ele PODE compartilhar (só vão para o profissional se ele marcar).
let quizAnswers = myDoc?.preferences?.answers || null;
if (!quizAnswers) {
  try {
    quizAnswers = JSON.parse(sessionStorage.getItem("safemind-preferences") || "null")?.answers || null;
  } catch {}
}
const me = {
  uid: user.uid,
  name: user.displayName || myDoc?.name || "Paciente",
  photo: myDoc?.photo || "",
  phone: myDoc?.phone || "",
  quizJson: (() => {
    const picked = pickQuizAnswers(quizAnswers);
    return Object.keys(picked).length ? JSON.stringify(picked) : "";
  })(),
};

let conversations = [];
let activeCid = null;
let activeVirtual = null; // conversa ainda não criada: { professionalId, info }
let stopMessages = null;
let initialDone = false;
let inlineShare = null;

const roleIn = (c) => (c.patientId === me.uid ? "patient" : "professional");
const activeConv = () => conversations.find((c) => c.id === activeCid);
const timeFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long" });
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

function shortTime(timestamp) {
  const t = ms(timestamp);
  if (!t) return "";
  return sameDay(t, Date.now())
    ? timeFmt.format(t)
    : new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(t);
}

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/* ---------- Escolha do que compartilhar (paciente) ---------- */
function shareControls(prefix, initial) {
  const box = el("div", "share-controls");
  const make = (id, label, hint, disabled, checked) => {
    const wrap = el("label", "share-option");
    const input = el("input");
    input.type = "checkbox";
    input.id = `${prefix}-${id}`;
    input.disabled = disabled;
    input.checked = checked && !disabled;
    const text = el("span", "");
    text.append(el("strong", "", label), el("small", "", hint));
    wrap.append(input, text);
    return { wrap, input };
  };
  const phone = make(
    "phone",
    "Meu telefone",
    me.phone ? me.phone : "Cadastre seu telefone em Configurações para poder compartilhar.",
    !me.phone,
    initial.phone,
  );
  const quiz = make(
    "quiz",
    "Respostas do meu questionário",
    me.quizJson
      ? "Se é a primeira vez, o que busca, formato e horários de preferência."
      : "Você ainda não respondeu o questionário.",
    !me.quizJson,
    initial.quiz,
  );
  box.append(phone.wrap, quiz.wrap);
  return {
    box,
    value: () => ({
      phone: phone.input.checked ? me.phone : "",
      quiz: quiz.input.checked ? me.quizJson : "",
    }),
  };
}

const shareOf = (conv) => ({ phone: conv?.patientPhone || "", quiz: conv?.patientQuiz || "" });

/* ---------- Lista de conversas ---------- */
async function renderList() {
  const list = $("conv-list");
  const items = await Promise.all(
    conversations.map(async (c) => {
      const who = await otherParty(c, me.uid);
      const li = el("li");
      const button = el("button", "chat-item");
      button.type = "button";
      if (c.id === activeCid) button.setAttribute("aria-current", "true");
      const copy = el("span", "chat-item__copy");
      const preview = el(
        "span",
        "chat-item__preview",
        (c.lastSenderId === me.uid ? "Você: " : "") + (c.lastMessage || ""),
      );
      copy.append(el("strong", "", who.name), preview);
      const meta = el("span", "chat-item__meta", shortTime(c.lastMessageAt));
      if (isUnread(c, me.uid)) {
        const dot = el("span", "chat-item__dot");
        dot.setAttribute("aria-label", "Mensagem não lida");
        meta.append(dot);
      }
      button.append(avatarEl(who.name, who.photo, "md"), copy, meta);
      button.addEventListener("click", () => openConversation(c.id));
      li.append(button);
      return li;
    }),
  );
  list.replaceChildren(...items);
  const empty = $("conv-empty");
  empty.hidden = conversations.length > 0 || Boolean(activeVirtual);
  empty.textContent = myProfessional
    ? "Quando um paciente enviar uma mensagem, a conversa aparece aqui."
    : "Você ainda não tem conversas. Abra o perfil de um profissional na Área do paciente e clique em Enviar mensagem.";
}

/* ---------- Conversa aberta ---------- */
function renderMessages(messages) {
  const box = $("messages");
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const nodes = [];
  let lastDay = 0;
  for (const m of messages) {
    const t = ms(m.createdAt) || Date.now();
    if (!lastDay || !sameDay(lastDay, t)) nodes.push(el("p", "chat-day", dayFmt.format(t)));
    lastDay = t;
    const bubble = el("div", "chat-bubble " + (m.senderId === me.uid ? "chat-bubble--mine" : "chat-bubble--theirs"));
    bubble.append(el("p", "", m.text), el("time", "", timeFmt.format(t)));
    nodes.push(bubble);
  }
  box.replaceChildren(...nodes);
  if (atBottom || !box.dataset.scrolled) {
    box.scrollTop = box.scrollHeight;
    box.dataset.scrolled = "1";
  }
}

async function currentWho() {
  if (activeVirtual) return activeVirtual.info;
  const conv = activeConv();
  return conv ? otherParty(conv, me.uid) : { name: "", photo: "" };
}

async function showWho() {
  const info = await currentWho();
  const who = $("thread-who");
  who.replaceChildren(avatarEl(info.name, info.photo, "md"), el("strong", "", info.name));
  who.setAttribute("aria-label", `Ver perfil de ${info.name}`);
}

async function openConversation(cid, virtual = null) {
  stopMessages?.();
  activeCid = cid;
  activeVirtual = virtual;
  window.safemindActiveChat = cid;
  $("chat-app").dataset.view = "thread";
  $("thread-empty").hidden = true;
  $("thread-view").hidden = false;
  $("messages").dataset.scrolled = "";
  $("messages").replaceChildren();
  $("chat-status").textContent = "";
  $("thread-delete").hidden = Boolean(virtual);
  history.replaceState(null, "", virtual ? `?com=${virtual.professionalId}` : `?c=${encodeURIComponent(cid)}`);

  // Paciente: botão "Dados compartilhados"; conversa nova: opções inline.
  const asPatient = virtual || activeConv()?.patientId === me.uid;
  $("thread-share").hidden = !asPatient || Boolean(virtual);
  $("share-note").hidden = !virtual;
  if (virtual) {
    inlineShare = shareControls("inline", { phone: false, quiz: false });
    $("share-inline").replaceChildren(inlineShare.box);
  }

  if (!virtual) stopMessages = watchMessages(cid, renderMessages);
  await showWho();
  renderList();
  $("message-input").focus({ preventScroll: true });
}

function maybeMarkRead() {
  const conv = activeConv();
  if (conv && isUnread(conv, me.uid) && !document.hidden)
    markRead(conv.id, roleIn(conv)).catch((error) => console.error("Firestore:", error.code));
}

async function openFromUrl() {
  const cid = params.get("c");
  const com = params.get("com");
  if (cid && conversations.some((c) => c.id === cid)) return openConversation(cid);
  if (com && com !== me.uid) {
    const existing = convoId(me.uid, com);
    if (conversations.some((c) => c.id === existing)) return openConversation(existing);
    try {
      const snap = await getDoc(doc(db, "professionals", com));
      if (snap.exists() && snap.data().status === "approved") {
        return openConversation(existing, {
          professionalId: com,
          info: { name: snap.data().name, photo: snap.data().photo || "" },
        });
      }
    } catch (error) {
      console.error("Firestore:", error.code);
    }
    $("thread-empty").textContent = "Esse profissional não está disponível para conversas.";
  }
}

/* ---------- Ver perfil ---------- */
const profileDialog = $("profile-dialog");

function section(title) {
  const wrap = el("section", "profile-section");
  wrap.append(el("h3", "", title));
  return wrap;
}

function line(label, value) {
  const row = el("p", "profile-line");
  row.append(el("span", "", label), el("strong", "", value));
  return row;
}

async function buildProfile() {
  const body = el("div", "profile");
  const conv = activeConv();
  const info = await currentWho();
  const head = el("div", "profile__head");
  head.append(avatarEl(info.name, info.photo, "xl"));
  const title = el("h2", "", info.name);
  title.id = "profile-title";
  const headText = el("div", "");
  headText.append(title);
  head.append(headText);
  body.append(head);

  const viewingPatient = conv ? conv.professionalId === me.uid : false;
  if (viewingPatient) {
    // Psicólogo vendo o paciente: só aparece o que o paciente permitiu.
    headText.append(el("p", "profile__role", "Paciente"));
    const contact = section("Contato");
    contact.append(
      line("Telefone", conv.patientPhone || "Não compartilhado pelo paciente"),
    );
    body.append(contact);
    const quiz = section("Questionário inicial");
    const described = describeQuiz(conv.patientQuiz);
    if (!described.length) {
      quiz.append(el("p", "settings-hint", "O paciente não compartilhou as respostas do questionário."));
    } else {
      for (const q of described) {
        const block = el("div", "profile-answer");
        block.append(el("h4", "", q.question));
        for (const item of q.items) {
          const row = el("p", "profile-answer__item");
          row.append(el("strong", "", item.title));
          if (item.desc) row.append(el("span", "", item.desc));
          if (item.urgent) row.append(el("em", "profile-answer__urgent", "Pediu apoio urgente"));
          block.append(row);
        }
        quiz.append(block);
      }
    }
    body.append(quiz);
  } else {
    // Paciente vendo o profissional (perfil público).
    const proId = activeVirtual ? activeVirtual.professionalId : conv?.professionalId;
    const pro = proId ? await professionalProfile(proId) : null;
    headText.append(el("p", "profile__role", "Psicólogo(a)" + (pro?.crp ? ` · CRP ${pro.crp}` : "")));
    if (!pro) {
      body.append(el("p", "settings-hint", "Não foi possível carregar o perfil deste profissional."));
    } else {
      const about = section("Sobre");
      const place = [pro.neighborhood, pro.city && pro.state ? `${pro.city}/${pro.state}` : pro.city]
        .filter(Boolean)
        .join(" · ");
      const modality = { presencial: "Presencial", online: "Online", ambos: "Presencial e online" }[pro.modality];
      if (pro.specialty) about.append(line("Especialidade", pro.specialty));
      if (place) about.append(line("Região", place));
      if (modality) about.append(line("Atendimento", modality));
      about.append(el("p", "profile__bio", pro.bio || "Este profissional ainda não escreveu uma apresentação."));
      body.append(about);
    }
  }
  return body;
}

async function openProfile() {
  if (!activeCid) return;
  $("profile-body").replaceChildren(await buildProfile());
  profileDialog.showModal();
}
$("thread-who").addEventListener("click", openProfile);
$("thread-profile").addEventListener("click", openProfile);
$("profile-close").addEventListener("click", () => profileDialog.close());
profileDialog.addEventListener("click", (event) => {
  if (event.target === profileDialog) profileDialog.close();
});

/* ---------- Dados compartilhados (paciente) ---------- */
const shareDialog = $("share-dialog");
let modalShare = null;
$("thread-share").addEventListener("click", () => {
  const conv = activeConv();
  if (!conv) return;
  const current = shareOf(conv);
  modalShare = shareControls("modal", { phone: Boolean(current.phone), quiz: Boolean(current.quiz) });
  $("share-modal-controls").replaceChildren(modalShare.box);
  $("share-status").textContent = "";
  shareDialog.showModal();
});
$("share-cancel").addEventListener("click", () => shareDialog.close());
shareDialog.addEventListener("click", (event) => {
  if (event.target === shareDialog) shareDialog.close();
});
$("share-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const conv = activeConv();
  if (!conv || !modalShare) return;
  try {
    await updateShare(conv.id, modalShare.value());
    shareDialog.close();
    $("chat-status").textContent = "Preferências de compartilhamento salvas.";
  } catch (error) {
    console.error("Firestore:", error.code);
    $("share-status").textContent = "Não foi possível salvar agora.";
  }
});

/* ---------- Envio ---------- */
$("composer").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $("message-input");
  const text = input.value.trim();
  if (!text || !activeCid) return;
  const button = $("send-button");
  button.disabled = true;
  $("chat-status").textContent = "";
  try {
    if (activeVirtual) {
      const chosen = inlineShare.value();
      await sendMessage({
        cid: activeCid,
        me: { ...me, sharePhone: chosen.phone, shareQuiz: chosen.quiz },
        role: "patient",
        text,
        newWith: activeVirtual.professionalId,
      });
      activeVirtual = null;
      $("share-note").hidden = true;
      $("thread-delete").hidden = false;
      $("thread-share").hidden = false;
      stopMessages = watchMessages(activeCid, renderMessages);
    } else {
      const conv = activeConv();
      const current = shareOf(conv);
      await sendMessage({
        cid: activeCid,
        me: { ...me, sharePhone: current.phone, shareQuiz: current.quiz },
        role: roleIn(conv),
        text,
      });
    }
    input.value = "";
  } catch (error) {
    console.error("Firestore:", error.code);
    $("chat-status").textContent = "Não foi possível enviar agora. Sua mensagem continua aqui; tente de novo.";
  }
  button.disabled = false;
  input.focus();
});

$("message-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $("composer").requestSubmit();
  }
});

$("thread-back").addEventListener("click", () => {
  $("chat-app").dataset.view = "list";
});

$("thread-delete").addEventListener("click", async () => {
  if (!activeCid || !window.confirm("Apagar esta conversa para as duas pessoas? Não há como desfazer.")) return;
  try {
    stopMessages?.();
    await deleteConversation(activeCid);
    activeCid = null;
    window.safemindActiveChat = null;
    $("thread-view").hidden = true;
    $("thread-empty").hidden = false;
    $("chat-app").dataset.view = "list";
    history.replaceState(null, "", "mensagens.html");
  } catch (error) {
    console.error("Firestore:", error.code);
    $("chat-status").textContent = "Não foi possível apagar a conversa agora.";
  }
});

/* ---------- Avisos do navegador ---------- */
const notifyButton = $("notify-button");
if ("Notification" in window && Notification.permission === "default") {
  notifyButton.hidden = false;
  notifyButton.addEventListener("click", async () => {
    const result = await Notification.requestPermission();
    notifyButton.hidden = result !== "default";
  });
}
document.addEventListener("visibilitychange", maybeMarkRead);

/* ---------- Início ---------- */
watchConversations(me.uid, {
  onList(list, state) {
    conversations = list;
    renderList();
    maybeMarkRead();
    if (activeCid && !activeVirtual) showWho();
    if (state.ready && !initialDone) {
      initialDone = true;
      root.classList.remove("auth-pending");
      $("chat-app").hidden = false;
      openFromUrl();
    }
  },
});
