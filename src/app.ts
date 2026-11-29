import { ApprovalLab } from "./kernel.js";
import { resetDatabases, read } from "./storage.js";
import type {
  Action,
  Approval,
  Context,
  Fault,
  Proposal,
  Workspace,
} from "./domain.js";

const scenarios = {
  clean: {
    title: "A clean, approved run",
    guide:
      "Approve the exact snapshot, execute it, then replay the request. The provider should create one ticket.",
    fault: "none",
  },
  edited: {
    title: "A proposal changes",
    guide:
      "Approve the snapshot, simulate an edit, then execute. The old approval must be rejected before a provider write.",
    fault: "none",
  },
  timeout: {
    title: "Timeout after a write",
    guide:
      "The provider commits a ticket, then reports a timeout. Discover the existing result instead of issuing another create.",
    fault: "timeout-after-create",
  },
  interrupted: {
    title: "Interrupted after the fence",
    guide:
      "The write fence commits but no provider call happens. Refresh or replay: the fence must still prevent an automatic retry.",
    fault: "crash-after-fence",
  },
  policy: {
    title: "Capability changes",
    guide:
      "Approve the snapshot, pause the create capability, then execute. Re-enabling it creates a new binding version; old approval stays stale.",
    fault: "none",
  },
  scope: {
    title: "Wrong workspace",
    guide:
      "Approve in this workspace. The execution request will deliberately use the other simulated workspace and must be denied.",
    fault: "none",
  },
  mismatch: {
    title: "A mismatched receipt",
    guide:
      "The provider returns different content. A correlation ID alone is not enough to mark the action successful.",
    fault: "receipt-mismatch",
  },
} satisfies Record<string, { title: string; guide: string; fault: Fault }>;
type Scenario = keyof typeof scenarios;
type View = {
  workspace: Workspace;
  scenario: Scenario;
  proposalId: string;
  approvalId?: string;
};
let lab: ApprovalLab;
let view: View;
let proposal: Proposal;
let approval: Approval | undefined;
let busy = false;
let message = "";

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error("Missing interface element: " + id);
  return found as T;
}
const context = (): Context => ({
  workspace: view.workspace,
  actor: "demo-operator",
});
const save = () =>
  sessionStorage.setItem("approval-lab-view", JSON.stringify(view));
const text = (id: string, value: string) => {
  element(id).textContent = value;
};

async function newScenario(
  workspace: Workspace,
  scenario: Scenario,
): Promise<void> {
  const ctx: Context = { workspace, actor: "demo-operator" };
  if (!(await lab.binding(ctx)).enabled) await lab.setBinding(ctx, true);
  proposal = await lab.createProposal(ctx);
  view = { workspace, scenario, proposalId: proposal.id };
  approval = undefined;
  message = "";
  save();
}

async function paint(): Promise<void> {
  proposal = await lab.proposal(view.proposalId);
  approval = view.approvalId
    ? await read<Approval>(lab.db, "approvals", view.approvalId)
    : undefined;
  const binding = await lab.binding(context());
  const action: Action | undefined = approval
    ? (await lab.actions(view.workspace)).find(
        (row) => row.id === approval!.operation,
      )
    : undefined;
  const creates = approval ? await lab.provider.calls(approval.operation) : 0;
  const receipts = approval
    ? await lab.provider.discover(approval.operation)
    : [];
  element<HTMLSelectElement>("workspace").value = view.workspace;
  element<HTMLSelectElement>("scenario").value = view.scenario;
  text("scenario-title", scenarios[view.scenario].title);
  text("scenario-guide", scenarios[view.scenario].guide);
  text("proposal-title", proposal.intent.title);
  text("proposal-description", proposal.intent.description);
  text("proposal-version", "v" + proposal.version);
  text("proposal-priority", proposal.intent.priority);
  text("binding-version", "v" + binding.version);
  text("binding-enabled", binding.enabled ? "Enabled" : "Paused");
  text("approved-version", approval ? "v" + approval.snapshot.version : "—");
  text(
    "approval-hash",
    approval ? approval.hash : "Approve a snapshot to bind its exact payload.",
  );
  text("create-count", String(creates));
  text("receipt-count", String(receipts.length));
  const stale =
    approval &&
    (approval.snapshot.version !== proposal.version ||
      approval.snapshot.bindingVersion !== binding.version ||
      !binding.enabled);
  const state =
    action?.status ||
    (message ? "blocked" : stale ? "stale" : approval ? "approved" : "draft");
  text("action-status", state.toUpperCase());
  element("action-status").dataset.state = state;
  text(
    "action-detail",
    message ||
      action?.reason ||
      (stale
        ? "Approval no longer matches this proposal or capability version."
        : approval
          ? "Snapshot recorded. No provider call has been made."
          : "Review the synthetic proposal and approve its exact snapshot."),
  );
  text("fence-status", action ? "Committed" : "Not acquired");
  text("receipt-id", action?.receiptId || "No verified receipt");
  const trace = element("trace");
  trace.replaceChildren();
  const events = (await lab.events(view.workspace))
    .filter(
      (row) =>
        (approval && row.operation === approval.operation) ||
        row.kind === "policy-changed",
    )
    .slice(-14);
  if (!events.length)
    trace.append(
      Object.assign(document.createElement("p"), {
        textContent: "The trace starts when you approve a snapshot.",
        className: "empty-trace",
      }),
    );
  for (const entry of events) {
    const row = document.createElement("li");
    row.className = "trace-item";
    const label = document.createElement("strong");
    label.textContent = entry.kind;
    const detail = document.createElement("p");
    detail.textContent = entry.detail;
    const stamp = document.createElement("small");
    stamp.textContent = new Date(entry.at).toLocaleTimeString();
    row.append(label, stamp, detail);
    trace.append(row);
  }
  text(
    "receipt-json",
    receipts.length
      ? JSON.stringify(receipts, null, 2)
      : "No simulated provider receipt exists for this operation.",
  );
  text(
    "approval-json",
    approval ? JSON.stringify(approval, null, 2) : "No approval recorded.",
  );
  for (const button of document.querySelectorAll<HTMLButtonElement>("button"))
    button.disabled = busy;
  element<HTMLButtonElement>("approve").disabled = busy || !binding.enabled;
  for (const id of ["execute", "concurrent", "replay", "edit"])
    element<HTMLButtonElement>(id).disabled = busy || !approval;
  element<HTMLButtonElement>("reconcile").disabled = busy || !action;
  element<HTMLButtonElement>("binding-toggle").disabled = busy || !approval;
  text(
    "binding-toggle",
    binding.enabled ? "Pause create capability" : "Re-enable capability",
  );
  for (const select of document.querySelectorAll<HTMLSelectElement>("select"))
    select.disabled = busy;
}

async function run(fn: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  message = "";
  for (const button of document.querySelectorAll<HTMLButtonElement>("button"))
    button.disabled = true;
  for (const select of document.querySelectorAll<HTMLSelectElement>("select"))
    select.disabled = true;
  try {
    await fn();
  } catch (error) {
    message =
      error instanceof Error
        ? error.message
        : "The local lab operation failed.";
  } finally {
    busy = false;
    try {
      await paint();
    } catch (error) {
      text(
        "fatal-error",
        "Local storage changed or is unavailable. Reload the lab. " +
          String(error),
      );
      element("fatal-error").hidden = false;
    }
  }
}

async function start(): Promise<void> {
  try {
    lab = await ApprovalLab.open();
    try {
      const raw = sessionStorage.getItem("approval-lab-view");
      if (!raw) throw new Error("New session");
      const parsed = JSON.parse(raw) as View;
      if (
        !scenarios[parsed.scenario] ||
        !["northstar", "fieldnote"].includes(parsed.workspace)
      )
        throw new Error("Unknown session");
      await lab.proposal(parsed.proposalId);
      view = parsed;
    } catch {
      await newScenario("northstar", "clean");
    }
    element("approve").onclick = () =>
      void run(async () => {
        approval = await lab.approve(view.proposalId, context());
        view.approvalId = approval.id;
        save();
      });
    element("edit").onclick = () =>
      void run(async () => {
        await lab.edit(view.proposalId, context(), {
          ...proposal.intent,
          title: proposal.intent.title + " [edited]",
        });
      });
    element("binding-toggle").onclick = () =>
      void run(async () => {
        await lab.setBinding(
          context(),
          !(await lab.binding(context())).enabled,
        );
      });
    const executeContext = (): Context =>
      view.scenario === "scope"
        ? {
            workspace:
              view.workspace === "northstar" ? "fieldnote" : "northstar",
            actor: "demo-operator",
          }
        : context();
    element("execute").onclick = () =>
      void run(async () => {
        await lab.execute(
          view.approvalId!,
          executeContext(),
          scenarios[view.scenario].fault,
        );
      });
    element("concurrent").onclick = () =>
      void run(async () => {
        await Promise.all([
          lab.execute(
            view.approvalId!,
            executeContext(),
            scenarios[view.scenario].fault,
          ),
          lab.execute(
            view.approvalId!,
            executeContext(),
            scenarios[view.scenario].fault,
          ),
        ]);
      });
    element("replay").onclick = () =>
      void run(async () => {
        await lab.execute(view.approvalId!, executeContext());
      });
    element("reconcile").onclick = () =>
      void run(async () => {
        await lab.reconcile(view.approvalId!, context());
      });
    element<HTMLSelectElement>("scenario").onchange = () =>
      void run(async () => {
        await newScenario(
          view.workspace,
          element<HTMLSelectElement>("scenario").value as Scenario,
        );
      });
    element<HTMLSelectElement>("workspace").onchange = () =>
      void run(async () => {
        await newScenario(
          element<HTMLSelectElement>("workspace").value as Workspace,
          view.scenario,
        );
      });
    element("reset").onclick = () =>
      void run(async () => {
        lab.close();
        await resetDatabases();
        sessionStorage.removeItem("approval-lab-view");
        lab = await ApprovalLab.open();
        await newScenario("northstar", "clean");
      });
    await paint();
  } catch (error) {
    text(
      "fatal-error",
      "This lab needs working IndexedDB and Web Crypto on HTTPS or localhost. " +
        String(error),
    );
    element("fatal-error").hidden = false;
  }
}
void start();
