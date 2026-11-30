/** Bounded support workflow. All business records and the ticket provider are local fixtures. */
import { ApprovalLab } from "./kernel.js";
import {
  canonical,
  receiptMatches,
  validateIntent,
  type Action,
  type Approval,
  type Context,
  type Fault,
  type Intent,
  type Proposal,
  type Receipt,
} from "./domain.js";
import { all, committed, read, result } from "./storage.js";
export const steps = [
  "intake",
  "context",
  "proposal",
  "approval",
  "execute",
  "verify",
  "record",
] as const;
export type Step = (typeof steps)[number];
export type StepState =
  | "pending"
  | "done"
  | "waiting"
  | "running"
  | "uncertain"
  | "held"
  | "rejected"
  | "blocked"
  | "escalated";
export type Node = {
  status: StepState;
  reason: string;
  input?: unknown;
  output?: unknown;
  at?: string;
};
export type Request = {
  id: string;
  account: string;
  topic: "access" | "billing";
  text: string;
};
export type Run = {
  id: string;
  createdAt: string;
  request: Request;
  fault: Fault;
  nodes: Record<Step, Node>;
  events: { at: string; step: Step; detail: string }[];
  proposalId?: string;
  approvalId?: string;
  receipt?: Receipt;
  closure?: { at: string; reason: string; kind: "manual-review" };
  outcome?: {
    ticketId: string;
    account: string;
    title: string;
    priority: string;
  };
};
export const requests: Request[] = [
  {
    id: "REQ-1042",
    account: "Cedar Studio",
    topic: "access",
    text: "Our new teammate cannot access the shared project. Please help us restore access before the onboarding session.",
  },
  {
    id: "REQ-1043",
    account: "Maple Works",
    topic: "billing",
    text: "Our invoice includes a duplicate seat. Please arrange a billing review and follow up with our account owner.",
  },
];
const knowledge = {
  access: {
    id: "KB-ACCESS",
    policy:
      "Confirm the workspace owner and route account access issues to the support queue. Never change permissions automatically.",
    owner: "Support operations",
    priority: "high" as const,
  },
  billing: {
    id: "KB-BILLING",
    policy:
      "Route invoice discrepancies to billing review. Do not issue a credit without a separate authorized decision.",
    owner: "Billing operations",
    priority: "normal" as const,
  },
};
export function gatherContext(request: Request) {
  return {
    ...knowledge[request.topic],
    account: request.account,
    requestId: request.id,
  };
}
export function propose(
  request: Request,
  context: ReturnType<typeof gatherContext>,
): Intent {
  return validateIntent({
    title: `${request.topic === "access" ? "Restore project access" : "Review duplicate invoice seat"} — ${request.account}`,
    description: `${request.text} Route to ${context.owner}. ${context.policy}`,
    priority: context.priority,
  });
}
const ctx: Context = { workspace: "northstar", actor: "demo-operator" };
const at = () => new Date().toISOString();
function mark(
  run: Run,
  step: Step,
  status: StepState,
  reason: string,
  input?: unknown,
  output?: unknown,
) {
  run.nodes[step] = {
    status,
    reason,
    at: at(),
    ...(input !== undefined ? { input } : {}),
    ...(output !== undefined ? { output } : {}),
  };
  run.events.push({ at: at(), step, detail: reason });
}
export class SupportWorkflow {
  constructor(readonly lab: ApprovalLab) {}
  static async open() {
    return new SupportWorkflow(await ApprovalLab.open());
  }
  close() {
    this.lab.close();
  }
  async get(id: string): Promise<Run> {
    const run = await read<Run>(this.lab.db, "runs", id);
    if (!run) throw new Error("Run not found in this browser.");
    return run;
  }
  async list(): Promise<Run[]> {
    return (await all<Run>(this.lab.db, "runs")).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }
  private async save(run: Run) {
    const tx = this.lab.db.transaction("runs", "readwrite", {
        durability: "strict",
      }),
      done = committed(tx);
    tx.objectStore("runs").put(run);
    await done;
  }
  private locked<T>(id: string, fn: () => Promise<T>): Promise<T> {
    if (!navigator.locks)
      throw new Error(
        "This browser needs Web Locks support to run the local workflow safely.",
      );
    return navigator.locks
      .request("support-workflow:" + id, fn)
      .then((value) => value);
  }
  async start(requestId: string, fault: Fault): Promise<Run> {
    if (!["none", "timeout-after-create", "receipt-mismatch"].includes(fault))
      throw new Error("Unsupported workflow scenario.");
    const request = requests.find((row) => row.id === requestId);
    if (!request) throw new Error("Unknown fictional request.");
    const run: Run = {
      id: crypto.randomUUID(),
      createdAt: at(),
      request: structuredClone(request),
      fault,
      nodes: Object.fromEntries(
        steps.map((step) => [
          step,
          { status: "pending", reason: "Waiting for prior step." },
        ]),
      ) as Record<Step, Node>,
      events: [],
    };
    mark(
      run,
      "intake",
      "done",
      "Fictional support request accepted.",
      request,
      { requestId: request.id, account: request.account, topic: request.topic },
    );
    const context = gatherContext(request);
    mark(
      run,
      "context",
      "done",
      "Matched the request topic to a local policy note.",
      { topic: request.topic },
      context,
    );
    const proposal: Proposal = {
      id: "run:" + run.id,
      workspace: ctx.workspace,
      version: 1,
      intent: propose(request, context),
    };
    run.proposalId = proposal.id;
    mark(
      run,
      "proposal",
      "done",
      "Prepared a proposed follow-up ticket from the request and policy.",
      { request, context },
      proposal,
    );
    mark(
      run,
      "approval",
      "waiting",
      "A person must review the exact proposed ticket.",
      proposal,
    );
    const tx = this.lab.db.transaction(["runs", "proposals"], "readwrite", {
        durability: "strict",
      }),
      done = committed(tx);
    const count = await result(tx.objectStore("proposals").count());
    if (count >= 30) {
      tx.abort();
      await done.catch(() => {});
      throw new Error(
        "Local demo is full. Use the technical lab reset to clear local records.",
      );
    }
    tx.objectStore("runs").add(run);
    tx.objectStore("proposals").add(proposal);
    await done;
    return run;
  }
  async approve(id: string): Promise<Run> {
    return this.locked(id, async () => {
      const run = await this.get(id);
      if (run.closure) throw new Error("This run is closed for manual review.");
      if (run.nodes.approval.status === "done") return run;
      if (run.nodes.approval.status !== "waiting" || !run.proposalId)
        throw new Error("This run is not waiting for a decision.");
      const current = await this.lab.proposal(run.proposalId);
      if (canonical(current) !== canonical(run.nodes.proposal.output))
        throw new Error(
          "Proposal changed. Start a new run to review the current request.",
        );
      const approval = await this.lab.approve(run.proposalId, ctx);
      run.approvalId = approval.id;
      mark(
        run,
        "approval",
        "done",
        "The demo operator approved the exact proposed payload.",
        current,
        {
          approvalId: approval.id,
          operation: approval.operation,
          approvedAt: approval.approvedAt,
        },
      );
      mark(
        run,
        "execute",
        "waiting",
        "Approved; ready to create a ticket with the local provider.",
        current.intent,
      );
      await this.save(run);
      return run;
    });
  }
  async reject(id: string, reason: string): Promise<Run> {
    return this.locked(id, async () => {
      const run = await this.get(id);
      if (run.closure) throw new Error("This run is closed for manual review.");
      if (run.nodes.approval.status !== "waiting")
        throw new Error("A decision has already been recorded.");
      if (!reason.trim() || reason.length > 300)
        throw new Error("Give a rejection reason of 1–300 characters.");
      mark(
        run,
        "approval",
        "rejected",
        reason.trim(),
        run.nodes.proposal.output,
        { decision: "rejected", reason: reason.trim() },
      );
      for (const step of ["execute", "verify", "record"] as const)
        mark(
          run,
          step,
          "blocked",
          "Stopped because the proposed action was rejected.",
        );
      await this.save(run);
      return run;
    });
  }
  private applyAction(run: Run, action: Action) {
    mark(
      run,
      "execute",
      action.status === "succeeded"
        ? "done"
        : action.status === "held"
          ? "held"
          : "uncertain",
      action.reason,
      run.nodes.proposal.output,
      action,
    );
    for (const step of ["verify", "record"] as const)
      run.nodes[step] = {
        status: action.status === "succeeded" ? "pending" : "blocked",
        reason:
          action.status === "succeeded"
            ? "Waiting for prior step."
            : "Waiting for a confirmed provider outcome.",
      };
    if (action.status === "succeeded")
      run.nodes.verify = {
        status: "waiting",
        reason: "Provider result confirmed; ready to inspect its receipt.",
      };
  }
  async execute(id: string): Promise<Run> {
    return this.locked(id, async () => {
      const run = await this.get(id);
      if (run.closure) throw new Error("This run is closed for manual review.");
      if (run.nodes.execute.status === "done") return run;
      if (run.nodes.approval.status !== "done" || !run.approvalId)
        throw new Error("Human approval is required first.");
      // A persisted running state survives page interruption. The underlying permanent operation fence
      // permits a later explicit execute to return the existing action without another provider create.
      if (["uncertain", "held"].includes(run.nodes.execute.status))
        throw new Error(
          "Discover the existing outcome before considering another action.",
        );
      mark(
        run,
        "execute",
        "running",
        "Execution started; operation fence is committed before provider access.",
        run.nodes.proposal.output,
      );
      await this.save(run);
      try {
        this.applyAction(
          run,
          await this.lab.execute(run.approvalId, ctx, run.fault),
        );
      } catch (error) {
        mark(
          run,
          "execute",
          "held",
          error instanceof Error ? error.message : "Execution held.",
        );
        for (const step of ["verify", "record"] as const)
          run.nodes[step] = {
            status: "blocked",
            reason: "Execution was held. Start a new run for a fresh review.",
          };
      }
      await this.save(run);
      return run;
    });
  }
  async recover(id: string): Promise<Run> {
    return this.locked(id, async () => {
      const run = await this.get(id);
      if (run.closure) throw new Error("This run is closed for manual review.");
      if (run.nodes.execute.status === "done") return run;
      if (
        !run.approvalId ||
        !["uncertain", "held", "running"].includes(run.nodes.execute.status)
      )
        throw new Error("There is no uncertain execution to discover.");
      this.applyAction(run, await this.lab.reconcile(run.approvalId, ctx));
      await this.save(run);
      return run;
    });
  }
  async verify(id: string): Promise<Run> {
    return this.locked(id, async () => {
      const run = await this.get(id);
      if (run.closure) throw new Error("This run is closed for manual review.");
      if (run.nodes.verify.status === "done") return run;
      if (run.nodes.execute.status !== "done" || !run.approvalId)
        throw new Error(
          "A confirmed execution is required before receipt verification.",
        );
      const approval = await this.lab.checkedApproval(run.approvalId, ctx),
        receipts = await this.lab.provider.discover(approval.operation);
      const receipt = receipts[0];
      if (
        receipts.length !== 1 ||
        !receipt ||
        !receiptMatches(receipt, approval)
      ) {
        mark(
          run,
          "verify",
          "held",
          "Receipt discovery did not return exactly one matching payload.",
          { operation: approval.operation },
          { matches: receipts.length },
        );
        run.nodes.record = {
          status: "blocked",
          reason: "Receipt verification failed.",
        };
      } else {
        run.receipt = receipt;
        mark(
          run,
          "verify",
          "done",
          "Exactly one receipt matches the approved ticket fields.",
          { operation: approval.operation },
          receipt,
        );
        run.nodes.record = {
          status: "waiting",
          reason: "Verified ticket is ready to record.",
        };
      }
      await this.save(run);
      return run;
    });
  }
  async record(id: string): Promise<Run> {
    return this.locked(id, async () => {
      const run = await this.get(id);
      if (run.closure) throw new Error("This run is closed for manual review.");
      if (run.nodes.record.status === "done") return run;
      if (run.nodes.verify.status !== "done" || !run.receipt)
        throw new Error("Verify the receipt before recording an outcome.");
      run.outcome = {
        ticketId: run.receipt.id,
        account: run.request.account,
        title: run.receipt.intent.title,
        priority: run.receipt.intent.priority,
      };
      mark(
        run,
        "record",
        "done",
        "Recorded the verified follow-up ticket in this browser.",
        run.receipt,
        run.outcome,
      );
      await this.save(run);
      return run;
    });
  }
  async escalate(id: string, reason: string): Promise<Run> {
    return this.locked(id, async () => {
      const run = await this.get(id);
      if (run.closure) return run;
      if (
        !["held", "uncertain"].includes(run.nodes.execute.status) &&
        run.nodes.verify.status !== "held"
      )
        throw new Error("Only a held or uncertain result can be escalated.");
      if (!reason.trim() || reason.length > 300)
        throw new Error("Give a manual-review reason of 1–300 characters.");
      run.closure = { at: at(), reason: reason.trim(), kind: "manual-review" };
      mark(
        run,
        "record",
        "escalated",
        "Closed for manual review: " + reason.trim(),
        {
          execution: run.nodes.execute.output,
          verification: run.nodes.verify.output,
        },
        run.closure,
      );
      await this.save(run);
      return run;
    });
  }
  async calls(run: Run) {
    if (!run.approvalId) return 0;
    const approval = await read<Approval>(
      this.lab.db,
      "approvals",
      run.approvalId,
    );
    return approval ? this.lab.provider.calls(approval.operation) : 0;
  }
}
