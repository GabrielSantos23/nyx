import { readSettings, updateSettings } from "./store";

export interface ModeFile {
  name: string;
  text: string;
}

export interface Mode {
  id: string;
  name: string;
  prompt: string;
  files: ModeFile[];
}

const DEFAULT_MODES: Mode[] = [
  {
    id: "general",
    name: "General",
    prompt: "",
    files: [],
  },
  {
    id: "sales",
    name: "Sales call",
    prompt:
      "I am selling in this call. Help me find the real need, answer objections with facts, and always move to a clear next step. Never promise prices, discounts or features I did not mention.",
    files: [],
  },
  {
    id: "meeting",
    name: "Team meeting",
    prompt:
      "This is a work meeting. Keep track of decisions, owners and deadlines. Point out when something was left without an owner.",
    files: [],
  },
  {
    id: "interview",
    name: "Job interview",
    prompt:
      "I am the candidate in a job interview. Answer as me, in the first person, in a natural spoken tone. Use my reference files (resume, job description) for facts about me. If a fact about me is missing, write [your example] instead of making it up.",
    files: [],
  },
  {
    id: "support",
    name: "Customer support",
    prompt:
      "I am helping a customer. Suggest calm, short replies, ask for the detail that is missing, and give steps one at a time.",
    files: [],
  },
  {
    id: "class",
    name: "Class or lecture",
    prompt:
      "I am studying. Explain the concepts simply, define terms as they come up, and give one short example.",
    files: [],
  },
];

export function getModes(): { modes: Mode[]; activeId: string } {
  const settings = readSettings();
  const modes = settings.modes?.length ? settings.modes : DEFAULT_MODES;
  const activeId = modes.some((m) => m.id === settings.activeModeId)
    ? settings.activeModeId!
    : modes[0].id;
  return { modes, activeId };
}

export function getActiveMode(): Mode {
  const { modes, activeId } = getModes();
  return modes.find((m) => m.id === activeId)!;
}

export function saveMode(mode: Mode): void {
  const { modes } = getModes();
  const exists = modes.some((m) => m.id === mode.id);
  updateSettings({
    modes: exists
      ? modes.map((m) => (m.id === mode.id ? mode : m))
      : [...modes, mode],
  });
}

export function deleteMode(id: string): void {
  const { modes } = getModes();
  if (modes.length > 1) {
    updateSettings({ modes: modes.filter((m) => m.id !== id) });
  }
}

export function setActiveMode(id: string): void {
  updateSettings({ activeModeId: id });
}
