// Agenda do psicólogo: consultas com pacientes que estão nos chats dele.
import { access } from "../shared/professional-access.js";
import {
  watchAppointments,
  createAppointment,
  cancelAppointment,
  listMyPatients,
  MODE_LABEL,
} from "../data/appointments-data.js";
import { avatarEl } from "../shared/avatar.js";

const { user, professional } = await access;
const $ = (id) => document.getElementById(id);
const form = $("patient-appt-form");
const status = $("patient-appt-status");
const list = $("patient-appt-list");
const dateFmt = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

let patients = [];
async function loadPatients() {
  const select = $("appt-patient");
  try {
    patients = await listMyPatients(user.uid);
  } catch (error) {
    console.error("Firestore:", error.code);
    patients = [];
  }
  $("patient-appt-empty").hidden = patients.length > 0;
  const options = patients.length
    ? [new Option("Selecione o paciente", ""), ...patients.map((p) => new Option(p.name, p.id))]
    : [new Option("Nenhum paciente nos chats ainda", "")];
  select.replaceChildren(...options);
  select.disabled = !patients.length;
  form.querySelector("button[type=submit]").disabled = !patients.length;
}

// Mostra o campo de link só para chamada de vídeo.
function syncMode() {
  $("appt-link-wrap").hidden = $("appt-mode").value !== "video";
}
$("appt-mode").addEventListener("change", syncMode);
syncMode();
$("appt-date").min = new Date().toISOString().slice(0, 10);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const patient = patients.find((p) => p.id === $("appt-patient").value);
  const date = $("appt-date").value;
  const time = $("appt-time").value;
  const startsAt = new Date(`${date}T${time}`).getTime();
  const link = $("appt-mode").value === "video" ? $("appt-link").value.trim() : "";
  if (!patient) return (status.textContent = "Escolha o paciente.");
  if (!Number.isFinite(startsAt) || startsAt < Date.now())
    return (status.textContent = "Escolha uma data e um horário no futuro.");
  if (link && !/^https:\/\/\S+$/.test(link))
    return (status.textContent = "O link precisa começar com https://");
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  status.textContent = "Marcando...";
  try {
    await createAppointment({
      professional: { uid: user.uid, name: professional.name || user.displayName },
      patient,
      startsAt,
      duration: Number($("appt-duration").value),
      mode: $("appt-mode").value,
      link,
      note: $("appt-note").value.trim(),
    });
    form.reset();
    syncMode();
    $("appt-duration").value = "50";
    status.textContent = `Consulta marcada com ${patient.name}. O paciente será avisado.`;
  } catch (error) {
    console.error("Firestore:", error.code);
    status.textContent = "Não foi possível marcar agora. Tente de novo.";
  }
  button.disabled = !patients.length;
});

function card(a) {
  const item = el("article", "appt-card" + (a.status === "cancelled" ? " appt-card--cancelled" : ""));
  const when = el("div", "appt-card__when");
  when.append(el("strong", "", timeFmt.format(a.startsAt)), el("span", "", dateFmt.format(a.startsAt)));
  const who = el("div", "appt-card__who");
  who.append(avatarEl(a.patientName, "", "sm"), el("strong", "", a.patientName));
  const meta = el(
    "p",
    "appt-card__meta",
    `${MODE_LABEL[a.mode] || a.mode} · ${a.duration} min` + (a.status === "cancelled" ? " · Cancelada" : ""),
  );
  const copy = el("div", "appt-card__copy");
  copy.append(who, meta);
  if (a.note) copy.append(el("p", "appt-card__note", a.note));
  item.append(when, copy);
  if (a.status === "scheduled" && a.startsAt > Date.now() - 60 * 60000) {
    const cancel = el("button", "btn btn--outline btn--sm", "Cancelar");
    cancel.type = "button";
    cancel.addEventListener("click", async () => {
      if (!window.confirm(`Cancelar a consulta com ${a.patientName}? O paciente será avisado.`)) return;
      cancel.disabled = true;
      try {
        await cancelAppointment(a.id);
        status.textContent = "Consulta cancelada. O paciente será avisado.";
      } catch (error) {
        console.error("Firestore:", error.code);
        cancel.disabled = false;
        status.textContent = "Não foi possível cancelar agora.";
      }
    });
    item.append(cancel);
  }
  return item;
}

function render(all) {
  const mine = all.filter((a) => a.professionalId === user.uid);
  const now = Date.now() - 60 * 60000;
  const upcoming = mine.filter((a) => a.status === "scheduled" && a.startsAt >= now);
  const past = mine
    .filter((a) => !(a.status === "scheduled" && a.startsAt >= now))
    .sort((a, b) => b.startsAt - a.startsAt)
    .slice(0, 10);
  const nodes = [];
  if (!upcoming.length) nodes.push(el("p", "settings-hint", "Nenhuma consulta marcada com pacientes."));
  nodes.push(...upcoming.map(card));
  if (past.length) {
    const details = el("details", "appt-past");
    details.append(el("summary", "", "Anteriores e canceladas"), ...past.map(card));
    nodes.push(details);
  }
  list.replaceChildren(...nodes);
}

loadPatients();
watchAppointments(user.uid, { onList: (all) => render(all) });
