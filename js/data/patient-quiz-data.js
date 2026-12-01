// Perguntas do questionário do paciente (as mesmas de questionario.html) para mostrar as respostas ao profissional.
export const PATIENT_QUIZ = [
  {
    key: "experiencia",
    question: "É sua primeira vez fazendo terapia?",
    options: [
      { value: "primeira-vez", title: "É minha primeira vez", desc: "Nunca fiz terapia antes" },
      { value: "ja-fiz-e-parei", title: "Já fiz, mas parei", desc: "Tive experiência anterior com terapia" },
      { value: "trocando-de-profissional", title: "Estou trocando de profissional", desc: "Quero encontrar alguém novo" },
    ],
  },
  {
    key: "momento",
    question: "Como você descreve o que está vivendo?",
    options: [
      { value: "pontual", title: "Estou passando por algo pontual", desc: "Quero entender e lidar melhor com isso" },
      { value: "padrao-antigo", title: "Isso já faz tempo e quero mudar", desc: "Sinto que repito padrões e quero evoluir" },
      { value: "autoconhecimento", title: "Estou bem, mas quero crescer", desc: "Busco autoconhecimento e desenvolvimento" },
      { value: "urgente", title: "Estou em sofrimento e preciso de apoio urgente", desc: "Preciso de ajuda agora", urgent: true },
      { value: "indeciso", title: "Ainda não tenho certeza", desc: "Quero conversar pra entender melhor" },
    ],
  },
  {
    key: "formato",
    question: "Prefere atendimento online ou presencial?",
    options: [
      { value: "online", title: "Online", desc: "De onde eu estiver, sem precisar sair de casa" },
      { value: "presencial", title: "Presencial", desc: "Encontros na minha cidade" },
      { value: "tanto-faz", title: "Tanto faz", desc: "Aberto(a) às duas opções" },
    ],
  },
  {
    key: "horarios",
    question: "Quais horários funcionam melhor pra você?",
    multi: true,
    options: [
      { value: "manha", title: "Manhã", desc: "" },
      { value: "tarde", title: "Tarde", desc: "" },
      { value: "noite", title: "Noite", desc: "" },
      { value: "fim-de-semana", title: "Finais de semana", desc: "" },
      { value: "flexivel", title: "Flexível / a combinar", desc: "" },
    ],
  },
];

// Só estas respostas podem ser compartilhadas (o diário emocional nunca é compartilhado).
export function pickQuizAnswers(answers) {
  const picked = {};
  for (const q of PATIENT_QUIZ) {
    const value = answers?.[q.key];
    if (q.multi && Array.isArray(value) && value.length) picked[q.key] = value.slice(0, 5);
    else if (!q.multi && typeof value === "string" && value) picked[q.key] = value;
  }
  return picked;
}

// Texto JSON compartilhado -> lista pronta para mostrar.
export function describeQuiz(json) {
  let data;
  try {
    data = typeof json === "string" ? JSON.parse(json) : json;
  } catch {
    return [];
  }
  if (!data || typeof data !== "object") return [];
  const result = [];
  for (const q of PATIENT_QUIZ) {
    const values = [].concat(data[q.key] ?? []);
    const items = values.map((v) => q.options.find((o) => o.value === v)).filter(Boolean);
    if (items.length) result.push({ question: q.question, items });
  }
  return result;
}
