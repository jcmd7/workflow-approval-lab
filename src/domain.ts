/** Independent synthetic lab contracts. No private project implementation is imported. */
export type Workspace = "northstar" | "fieldnote";
export type Context = { workspace: Workspace; actor: "demo-operator" };
export type Intent = {
  title: string;
  description: string;
  priority: "normal" | "high";
};
export type Proposal = {
  id: string;
  workspace: Workspace;
  version: number;
  intent: Intent;
};
export type Binding = {
  workspace: Workspace;
  version: number;
  enabled: boolean;
};
export type Snapshot = Proposal & {
  actor: "demo-operator";
  provider: "local-simulator";
  environment: "browser-lab";
  bindingVersion: number;
};
export type Approval = {
  id: string;
  operation: string;
  snapshot: Snapshot;
  hash: string;
  approvedAt: string;
};
export type Status = "fenced" | "uncertain" | "succeeded" | "held";
export type Action = {
  id: string;
  workspace: Workspace;
  approvalId: string;
  hash: string;
  status: Status;
  reason: string;
  receiptId?: string;
  fenceAt: string;
};
export type Event = {
  id?: number;
  operation: string;
  workspace: Workspace;
  kind: string;
  detail: string;
  at: string;
};
export type Receipt = {
  id: string;
  operation: string;
  workspace: Workspace;
  hash: string;
  intent: Intent;
};
export type Fault =
  | "none"
  | "timeout-after-create"
  | "crash-after-fence"
  | "receipt-mismatch";

export function validateIntent(raw: unknown): Intent {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("A structured proposal is required.");
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).sort().join(",") !== "description,priority,title")
    throw new Error("Unexpected proposal fields.");
  if (
    typeof value.title !== "string" ||
    !value.title.trim() ||
    value.title.length > 120
  )
    throw new Error("Title must contain 1–120 characters.");
  if (
    typeof value.description !== "string" ||
    !value.description.trim() ||
    value.description.length > 500
  )
    throw new Error("Description must contain 1–500 characters.");
  if (value.priority !== "normal" && value.priority !== "high")
    throw new Error("Unsupported priority.");
  return {
    title: value.title.trim(),
    description: value.description.trim(),
    priority: value.priority,
  };
}

export function canonical(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(record)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonical(record[key]))
        .join(",") +
      "}"
    );
  }
  throw new Error("Only finite JSON values can be approved.");
}

export async function digest(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical(value)),
  );
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function validateContext(context: Context): void {
  if (
    context.actor !== "demo-operator" ||
    !["northstar", "fieldnote"].includes(context.workspace)
  )
    throw new Error("Unknown simulated operator context.");
}
export function snapshot(
  proposal: Proposal,
  context: Context,
  bindingVersion = 1,
): Snapshot {
  validateContext(context);
  if (proposal.workspace !== context.workspace)
    throw new Error("Workspace scope does not match the proposal.");
  if (
    !Number.isSafeInteger(proposal.version) ||
    proposal.version < 1 ||
    !proposal.id
  )
    throw new Error("Invalid proposal identity/version.");
  if (!Number.isSafeInteger(bindingVersion) || bindingVersion < 1)
    throw new Error("Invalid capability version.");
  return {
    id: proposal.id,
    workspace: proposal.workspace,
    version: proposal.version,
    intent: validateIntent(proposal.intent),
    actor: context.actor,
    provider: "local-simulator",
    environment: "browser-lab",
    bindingVersion,
  };
}

export function receiptMatches(receipt: Receipt, approval: Approval): boolean {
  return (
    receipt.operation === approval.operation &&
    receipt.workspace === approval.snapshot.workspace &&
    receipt.hash === approval.hash &&
    canonical(receipt.intent) === canonical(approval.snapshot.intent)
  );
}
