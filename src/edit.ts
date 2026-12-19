import type { Issue, IssueFields, StatusCategory } from "./beads";
import { descendantsOf, filterOptions } from "./board";

/** What the issue form holds: every field a person can edit. */
export interface FormValues {
  title: string;
  issue_type: string;
  priority: number;
  status: string;
  assignee: string;
  parent: string;
  labels: string[];
  description: string;
  design: string;
  acceptance_criteria: string;
  notes: string;
}

/** The fields with a single value, which is every one but the labels. */
const SINGLE = [
  "title",
  "issue_type",
  "priority",
  "status",
  "assignee",
  "parent",
  "description",
  "design",
  "acceptance_criteria",
  "notes",
] as const;

type SingleField = (typeof SINGLE)[number];

/** Of those, the ones a new issue can do without. */
const OPTIONAL: SingleField[] = [
  "assignee",
  "parent",
  "description",
  "design",
  "acceptance_criteria",
  "notes",
];

export const FIELD_NAMES: Record<SingleField, string> = {
  title: "Title",
  issue_type: "Type",
  priority: "Priority",
  status: "Status",
  assignee: "Assignee",
  parent: "Parent",
  description: "Description",
  design: "Design",
  acceptance_criteria: "Acceptance criteria",
  notes: "Notes",
};

/** What the form starts with for a new issue: bd's own defaults. */
export const NEW_ISSUE: FormValues = {
  title: "",
  issue_type: "task",
  priority: 2,
  status: "open",
  assignee: "",
  parent: "",
  labels: [],
  description: "",
  design: "",
  acceptance_criteria: "",
  notes: "",
};

export function formValues(issue: Issue): FormValues {
  return {
    title: issue.title,
    issue_type: issue.issue_type,
    priority: issue.priority,
    status: issue.status,
    assignee: issue.assignee ?? "",
    parent: issue.parent ?? "",
    labels: issue.labels ?? [],
    description: issue.description ?? "",
    design: issue.design ?? "",
    acceptance_criteria: issue.acceptance_criteria ?? "",
    notes: issue.notes ?? "",
  };
}

/** The labels in a comma-separated list, each once. bd splits labels on commas too. */
export function parseLabels(text: string): string[] {
  const labels = text
    .split(",")
    .map((label) => label.trim())
    .filter(Boolean);
  return [...new Set(labels)];
}

/** What to send bd to create an issue: the optional fields only where something was entered. */
export function newIssueFields(values: FormValues): IssueFields {
  const fields: IssueFields = {
    title: values.title,
    issue_type: values.issue_type,
    priority: values.priority,
    status: values.status,
  };
  for (const key of OPTIONAL) {
    if (String(values[key]).trim()) set(fields, key, values);
  }
  if (values.labels.length > 0) fields.add_labels = values.labels;
  return fields;
}

/**
 * What to send bd to turn `before` into `after`: only the fields that differ, so an edit
 * doesn't write back a stale copy of a field someone else has changed since.
 */
export function changedFields(before: FormValues, after: FormValues): IssueFields {
  const fields: IssueFields = {};
  for (const key of SINGLE) {
    if (after[key] !== before[key]) set(fields, key, after);
  }
  const added = after.labels.filter((label) => !before.labels.includes(label));
  const removed = before.labels.filter((label) => !after.labels.includes(label));
  if (added.length > 0) fields.add_labels = added;
  if (removed.length > 0) fields.remove_labels = removed;
  return fields;
}

function set(fields: IssueFields, key: SingleField, values: FormValues): void {
  (fields as Record<SingleField, string | number>)[key] = values[key];
}

export function hasChanges(fields: IssueFields): boolean {
  return Object.keys(fields).length > 0;
}

/**
 * The names of the fields that saving `fields` would overwrite although someone else changed
 * them after the form opened: `opened` is the issue as it was then, `latest` as it is now.
 * Labels are left out, since they are added and removed one by one.
 */
export function overwritten(opened: Issue, latest: Issue | undefined, fields: IssueFields): string[] {
  if (!latest) return [];
  const [then, now] = [formValues(opened), formValues(latest)];
  return SINGLE.filter(
    (key) => fields[key] !== undefined && now[key] !== then[key] && now[key] !== fields[key],
  ).map((key) => FIELD_NAMES[key]);
}

const CATEGORY_ORDER: StatusCategory[] = ["active", "wip", "frozen", "done"];

/** Every status of the workspace, in the order work moves through the categories. */
export function statusChoices(categories: Record<string, StatusCategory>): string[] {
  const rank = (status: string) => CATEGORY_ORDER.indexOf(categories[status]);
  return Object.keys(categories).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * The issues that can become a parent, in groups: those that aren't closed, without the
 * issue itself and its descendants, which would make a loop.
 */
export function parentChoices(
  issues: Issue[],
  categories: Record<string, StatusCategory>,
  issueId?: string,
): [group: string, issues: Issue[]][] {
  const own = issueId ? descendantsOf(issueId, issues) : new Set<string>();
  const allowed = (issue: Issue) => !own.has(issue.id);
  const { epics, features } = filterOptions(issues, categories);
  const others = issues
    .filter(
      (issue) =>
        issue.issue_type !== "epic" &&
        issue.issue_type !== "feature" &&
        categories[issue.status] !== "done",
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  const groups: [string, Issue[]][] = [
    ["Epics", epics.filter(allowed)],
    ["Features", features.filter(allowed)],
    ["Other issues", others.filter(allowed)],
  ];
  return groups.filter(([, items]) => items.length > 0);
}
