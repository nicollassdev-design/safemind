// Consultas marcadas pelo psicólogo com pacientes que estão nos chats dele.
//   appointments/{id}: professionalId, patientId, professionalName, patientName, startsAt (ms),
//   duration, mode (video|presencial|telefone), link, note, status (scheduled|cancelled),
//   createdAt, updatedAt, patientSeenAt (null = o paciente ainda não viu)
import { db } from "../firebase/firebase-init.js";
import {
  doc,
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  updateDoc,
  getDocs,
  deleteDoc,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const MODE_LABEL = { video: "Chamada de vídeo", presencial: "Presencial", telefone: "Telefone" };

const read = (snap) => ({ id: snap.id, ...snap.data() });

export function watchAppointments(uid, { onList, onChange }) {
  const maps = { patientId: new Map(), professionalId: new Map() };
  const primed = { patientId: false, professionalId: false };
  const emit = () => {
    const list = [...new Map([...maps.patientId, ...maps.professionalId]).values()].sort(
      (a, b) => a.startsAt - b.startsAt,
    );
    onList?.(list, { ready: primed.patientId && primed.professionalId });
  };
  const stops = ["patientId", "professionalId"].map((field) =>
    onSnapshot(
      query(collection(db, "appointments"), where(field, "==", uid)),
      (snap) => {
        const initial = !primed[field];
        snap.docChanges().forEach((change) => {
          if (change.type === "removed") maps[field].delete(change.doc.id);
          else maps[field].set(change.doc.id, read(change.doc));
          onChange?.({ type: change.type, appointment: read(change.doc) }, { initial });
        });
        primed[field] = true;
        emit();
      },
      (error) => {
        console.error("Firestore:", error.code);
        primed[field] = true;
        emit();
      },
    ),
  );
  return () => stops.forEach((stop) => stop());
}

export async function createAppointment({ professional, patient, startsAt, duration, mode, link, note }) {
  const now = Date.now();
  await addDoc(collection(db, "appointments"), {
    professionalId: professional.uid,
    professionalName: String(professional.name || "Profissional").slice(0, 120),
    patientId: patient.id,
    patientName: String(patient.name || "Paciente").slice(0, 120),
    startsAt,
    duration,
    mode,
    link: link || "",
    note: String(note || "").slice(0, 500),
    status: "scheduled",
    createdAt: now,
    updatedAt: now,
    patientSeenAt: null,
  });
}

// Cancelar também "reacende" o aviso para o paciente (patientSeenAt volta a null).
export function cancelAppointment(id) {
  return updateDoc(doc(db, "appointments", id), {
    status: "cancelled",
    updatedAt: Date.now(),
    patientSeenAt: null,
  });
}

export function markAppointmentSeen(id) {
  return updateDoc(doc(db, "appointments", id), { patientSeenAt: Date.now() });
}

// Pacientes que já escreveram para este psicólogo (os "pacientes dos chats").
export async function listMyPatients(professionalUid) {
  const snap = await getDocs(
    query(collection(db, "conversations"), where("professionalId", "==", professionalUid)),
  );
  return snap.docs
    .map((d) => ({ id: d.data().patientId, name: d.data().patientName || "Paciente", photo: d.data().patientPhoto || "" }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

export async function deleteAllAppointments(uid) {
  for (const field of ["patientId", "professionalId"]) {
    const snap = await getDocs(query(collection(db, "appointments"), where(field, "==", uid)));
    for (const item of snap.docs) await deleteDoc(item.ref);
  }
}
