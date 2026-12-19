import type { Issue, IssueFields } from "./beads";
import { el, icon } from "./dom";
import {
  changedFields,
  FIELD_NAMES,
  formValues,
  hasChanges,
  NEW_ISSUE,
  newIssueFields,
  overwritten,
  parseLabels,
  type FormValues,
} from "./edit";
import { humanize } from "./format";

export interface IssueFormOptions {
  /** The issue to edit; left out to create one. */
  issue?: Issue;
  /** What a new issue starts with, where that isn't bd's default. */
  defaults?: Partial<FormValues>;
  types: string[];
  statuses: string[];
  /** Suggestions for the assignee, which can be any name. */
  assignees: string[];
  /** The issues offered as a parent, in groups. */
  parents: [group: string, issues: Issue[]][];
  /** The edited issue as the board has it now, to notice a change made while the form was open. */
  latest(): Issue | undefined;
  /** Writes the fields. The form closes when this resolves and shows the error when it rejects. */
  save(fields: IssueFields): Promise<void>;
}

type Option = [value: string, label: string];

const PRIORITIES: Option[] = [
  ["0", "P0 · highest"],
  ["1", "P1"],
  ["2", "P2"],
  ["3", "P3"],
  ["4", "P4 · lowest"],
];

/** Closes the form that is open, if any. */
let closeOpenForm: (() => void) | null = null;

export function issueFormOpen(): boolean {
  return closeOpenForm !== null;
}

/** Closes the form without saving or asking, for when its workspace goes away. */
export function closeIssueForm(): void {
  closeOpenForm?.();
}

/** Shows the form to create or edit an issue in a modal dialog. */
export function openIssueForm(options: IssueFormOptions): void {
  closeIssueForm();
  const { issue } = options;
  const start: FormValues = issue ? formValues(issue) : { ...NEW_ISSUE, ...options.defaults };
  const opener = document.activeElement;

  const title = el("input", { type: "text", autocomplete: "off", placeholder: "What needs doing?" });
  title.value = start.title;
  const type = select(options.types.map((name): Option => [name, name]), start.issue_type);
  const priority = select(PRIORITIES, String(start.priority));
  const status = select(
    options.statuses.map((name): Option => [name, humanize(name)]),
    start.status,
  );
  const assignee = el("input", {
    type: "text",
    autocomplete: "off",
    spellcheck: "false",
    list: "issue-form-assignees",
    placeholder: "Unassigned",
  });
  assignee.value = start.assignee;
  const parent = parentSelect(options.parents, start.parent);
  const labels = el("input", { type: "text", autocomplete: "off", spellcheck: "false" });
  labels.value = start.labels.join(", ");
  const description = textarea(start.description, 8);
  const design = textarea(start.design, 4);
  const acceptance = textarea(start.acceptance_criteria, 4);
  const notes = textarea(start.notes, 4);

  const read = (): FormValues => ({
    title: title.value.trim(),
    issue_type: type.value,
    priority: Number(priority.value),
    status: status.value,
    assignee: assignee.value.trim(),
    parent: parent.value,
    labels: parseLabels(labels.value),
    description: description.value,
    design: design.value,
    acceptance_criteria: acceptance.value,
    notes: notes.value,
  });
  // Read back from the controls, which can alter a value: a text area drops carriage returns.
  // Comparing with the issue itself would report those as edits.
  const initial = read();
  const changes = () => changedFields(initial, read());

  const message = el("p", { class: "form-message", "aria-live": "polite" });
  const cancel = el("button", { type: "button", class: "button" }, "Cancel");
  const save = el(
    "button",
    { type: "submit", class: "button primary", title: "Save (⌘↩)" },
    issue ? "Save" : "Create issue",
  );
  const saveLabel = save.textContent;
  const closeButton = el(
    "button",
    { type: "button", class: "icon-button", "aria-label": "Close", title: "Close (Esc)" },
    icon("close"),
  );
  const body = el(
    "div",
    { class: "form-body" },
    field(FIELD_NAMES.title, title),
    el(
      "div",
      { class: "form-row" },
      field(FIELD_NAMES.issue_type, type),
      field(FIELD_NAMES.priority, priority),
      field(FIELD_NAMES.status, status),
    ),
    el(
      "div",
      { class: "form-row" },
      field(FIELD_NAMES.assignee, assignee),
      field(FIELD_NAMES.parent, parent),
    ),
    field("Labels", labels, "separated by commas"),
    field(FIELD_NAMES.description, description, "Markdown"),
    el(
      "details",
      { class: "form-more", open: Boolean(start.design || start.acceptance_criteria || start.notes) },
      el("summary", {}, "Design, acceptance criteria and notes"),
      field(FIELD_NAMES.design, design),
      field(FIELD_NAMES.acceptance_criteria, acceptance),
      field(FIELD_NAMES.notes, notes),
    ),
    el(
      "datalist",
      { id: "issue-form-assignees" },
      options.assignees.map((name) => el("option", { value: name })),
    ),
  );
  const form = el(
    "form",
    { novalidate: true },
    el(
      "header",
      { class: "form-header" },
      el("h2", { id: "issue-form-heading" }, issue ? `Edit ${issue.id}` : "New issue"),
      closeButton,
    ),
    body,
    el("footer", { class: "form-footer" }, message, cancel, save),
  );
  const dialog = el("dialog", { class: "issue-form", "aria-labelledby": "issue-form-heading" }, form);

  let saving = false;
  /** Set once the user has been asked whether to discard their changes. */
  let discarding = false;
  /** The overwrites the user was last warned about, which a second Save accepts. */
  let accepted = "";

  const say = (text: string, kind: "error" | "warn" = "error") => {
    message.textContent = text;
    message.className = `form-message ${kind}`;
  };
  const keepEditing = () => {
    if (!discarding) return;
    discarding = false;
    cancel.textContent = "Cancel";
    say("");
  };
  const setSaving = (busy: boolean) => {
    saving = busy;
    body.inert = busy;
    save.disabled = cancel.disabled = closeButton.disabled = busy;
    save.textContent = busy ? "Saving…" : saveLabel;
  };

  const close = () => {
    if (closeOpenForm !== close) return;
    closeOpenForm = null;
    if (dialog.open) dialog.close();
    dialog.remove();
    refocus(opener);
  };
  const requestClose = () => {
    if (saving) return;
    if (!discarding && hasChanges(changes())) {
      discarding = true;
      cancel.textContent = "Discard";
      say("You have unsaved changes. Press Esc again to discard them.", "warn");
      return;
    }
    close();
  };

  const submit = async () => {
    if (saving) return;
    keepEditing();
    const values = read();
    if (!values.title) {
      say("Give the issue a title.");
      title.focus();
      return;
    }
    const fields = issue ? changes() : newIssueFields(values);
    if (issue && !hasChanges(fields)) {
      close();
      return;
    }
    const clashes = issue ? overwritten(issue, options.latest(), fields) : [];
    if (clashes.length > 0 && clashes.join() !== accepted) {
      accepted = clashes.join();
      const [what, them] =
        clashes.length === 1 ? [`${clashes[0]} was`, "it"] : [`${list(clashes)} were`, "them"];
      say(`${what} changed by someone else while you were editing. Save again to overwrite ${them}.`, "warn");
      return;
    }
    say("");
    setSaving(true);
    try {
      await options.save(fields);
      close();
    } catch (error) {
      setSaving(false);
      say(error instanceof Error ? error.message : String(error));
      save.focus();
    }
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void submit();
  });
  form.addEventListener("input", keepEditing);
  cancel.addEventListener("click", requestClose);
  closeButton.addEventListener("click", requestClose);
  // Esc. Some webviews let a second Esc through whatever happens here, which closes the dialog.
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    requestClose();
  });
  dialog.addEventListener("close", close);
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  // A click on the backdrop lands on the dialog itself. Checking where the press began keeps
  // a text selection dragged out of the form from closing it.
  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = event.target === dialog;
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && pressedBackdrop) requestClose();
  });

  closeOpenForm = close;
  document.body.append(dialog);
  dialog.showModal();
  title.focus();
}

function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return el(
    "label",
    { class: "field" },
    el("span", { class: "field-label" }, label, hint && el("span", { class: "field-hint" }, hint)),
    control,
  );
}

function textarea(value: string, rows: number): HTMLTextAreaElement {
  const area = el("textarea", { rows });
  area.value = value;
  return area;
}

/** A select showing `value`, which gets an option of its own if the choices don't have it. */
function select(choices: Option[], value: string): HTMLSelectElement {
  const all = choices.some(([v]) => v === value) ? choices : [...choices, [value, value] as Option];
  const node = el("select", {}, all.map(option));
  node.value = value;
  return node;
}

function parentSelect(groups: [string, Issue[]][], value: string): HTMLSelectElement {
  const known = groups.some(([, issues]) => issues.some((issue) => issue.id === value));
  const node = el(
    "select",
    {},
    option(["", "No parent"]),
    // A parent that isn't offered, such as a closed epic, stays selectable.
    value && !known && option([value, value]),
    groups.map(([label, issues]) =>
      el(
        "optgroup",
        { label },
        issues.map((issue) => option([issue.id, `${issue.id} · ${truncate(issue.title, 60)}`])),
      ),
    ),
  );
  node.value = value;
  return node;
}

function option([value, label]: Option): HTMLOptionElement {
  return el("option", { value }, label);
}

/** Focus goes back to what opened the form, or to the button a reload has put in its place. */
function refocus(opener: Element | null): void {
  if (!(opener instanceof HTMLElement)) return;
  const action = opener.dataset.action;
  const target =
    opener.isConnected || !action
      ? opener
      : document.querySelector<HTMLElement>(`[data-action="${CSS.escape(action)}"]`);
  target?.focus();
}

/** "Title, status and notes". */
function list(names: string[]): string {
  const words = names.map((name, i) => (i === 0 ? name : name.toLowerCase()));
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
