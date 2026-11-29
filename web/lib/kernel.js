import { canonical, digest, snapshot, validateContext, } from "./domain.js";
import { ACTION_DB, all, committed, event, openDb, read, result, } from "./storage.js";
import { SimulatedProvider } from "./provider.js";
export class ApprovalLab {
    db;
    provider;
    constructor(db, provider) {
        this.db = db;
        this.provider = provider;
    }
    static async open() {
        return new ApprovalLab(await openDb(ACTION_DB), await SimulatedProvider.open());
    }
    close() {
        this.db.close();
        this.provider.close();
    }
    async binding(context) {
        validateContext(context);
        const binding = await read(this.db, "bindings", context.workspace);
        if (!binding)
            throw new Error("Local capability binding is missing. Reset the lab.");
        return binding;
    }
    async setBinding(context, enabled) {
        validateContext(context);
        const tx = this.db.transaction(["bindings", "events"], "readwrite", {
            durability: "strict",
        });
        const done = committed(tx);
        const current = await result(tx.objectStore("bindings").get(context.workspace));
        if (!current) {
            tx.abort();
            await done.catch(() => { });
            throw new Error("Capability binding is missing.");
        }
        const next = { ...current, version: current.version + 1, enabled };
        tx.objectStore("bindings").put(next);
        event(tx, {
            operation: "policy:" + context.workspace,
            workspace: context.workspace,
            kind: "policy-changed",
            detail: `Create capability ${enabled ? "enabled" : "paused"} at binding version ${next.version}.`,
        });
        await done;
        return next;
    }
    async createProposal(context) {
        const proposal = {
            id: crypto.randomUUID(),
            workspace: context.workspace,
            version: 1,
            intent: {
                title: "Review the demo onboarding checklist",
                description: "Create a synthetic follow-up ticket for the sandbox onboarding review. No customer data or external service is involved.",
                priority: "normal",
            },
        };
        snapshot(proposal, context);
        const tx = this.db.transaction("proposals", "readwrite", {
            durability: "strict",
        });
        const done = committed(tx);
        if ((await result(tx.objectStore("proposals").count())) >= 30) {
            tx.abort();
            await done.catch(() => { });
            throw new Error("The local lab is full. Reset it to start again.");
        }
        tx.objectStore("proposals").add(proposal);
        await done;
        return proposal;
    }
    async proposal(id) {
        const proposal = await read(this.db, "proposals", id);
        if (!proposal)
            throw new Error("Proposal was not found in this local lab.");
        return proposal;
    }
    async edit(id, context, intent) {
        const tx = this.db.transaction("proposals", "readwrite", {
            durability: "strict",
        });
        const done = committed(tx);
        try {
            const proposal = await result(tx.objectStore("proposals").get(id));
            if (!proposal)
                throw new Error("Unknown proposal.");
            snapshot(proposal, context);
            const next = {
                ...proposal,
                version: proposal.version + 1,
                intent: snapshot({ ...proposal, intent }, context).intent,
            };
            tx.objectStore("proposals").put(next);
            await done;
            return next;
        }
        catch (error) {
            try {
                tx.abort();
            }
            catch {
                /* already closed */
            }
            await done.catch(() => { });
            throw error;
        }
    }
    async approve(id, context) {
        const binding = await this.binding(context);
        if (!binding.enabled)
            throw new Error("Create capability is paused in this sandbox workspace.");
        const proposal = await this.proposal(id), bound = snapshot(proposal, context, binding.version), hash = await digest(bound);
        const approval = {
            id: crypto.randomUUID(),
            operation: hash,
            snapshot: bound,
            hash,
            approvedAt: new Date().toISOString(),
        };
        const tx = this.db.transaction(["proposals", "bindings", "approvals", "events"], "readwrite", { durability: "strict" });
        const done = committed(tx);
        try {
            const current = await result(tx.objectStore("proposals").get(id));
            if (canonical(current) !== canonical(proposal))
                throw new Error("Proposal changed while approval was being prepared.");
            const latestBinding = await result(tx.objectStore("bindings").get(context.workspace));
            if (!latestBinding?.enabled || latestBinding.version !== binding.version)
                throw new Error("Capability changed while approval was being prepared.");
            tx.objectStore("approvals").add(approval);
            event(tx, {
                operation: hash,
                workspace: context.workspace,
                kind: "approved",
                detail: `Bound to proposal version ${proposal.version} and exact payload hash.`,
            });
            await done;
            return approval;
        }
        catch (error) {
            try {
                tx.abort();
            }
            catch {
                /* already closed */
            }
            await done.catch(() => { });
            throw error;
        }
    }
    async checkedApproval(id, context) {
        const approval = await read(this.db, "approvals", id);
        if (!approval)
            throw new Error("Approval was not found.");
        const expected = snapshot(approval.snapshot, context, approval.snapshot.bindingVersion);
        if (canonical(expected) !== canonical(approval.snapshot) ||
            (await digest(expected)) !== approval.hash ||
            approval.operation !== approval.hash)
            throw new Error("Approval integrity check failed.");
        return approval;
    }
    async execute(id, context, fault = "none") {
        if (![
            "none",
            "timeout-after-create",
            "crash-after-fence",
            "receipt-mismatch",
        ].includes(fault))
            throw new Error("Unknown local fault scenario.");
        const approval = await this.checkedApproval(id, context);
        // Hash work happens before opening the short transaction; no external awaits inside it.
        const tx = this.db.transaction(["proposals", "bindings", "actions", "events"], "readwrite", { durability: "strict" });
        const done = committed(tx);
        let existing;
        const action = {
            id: approval.operation,
            workspace: context.workspace,
            approvalId: approval.id,
            hash: approval.hash,
            status: "fenced",
            reason: "Execution fence committed before provider access.",
            fenceAt: new Date().toISOString(),
        };
        try {
            existing = await result(tx.objectStore("actions").get(action.id));
            if (!existing) {
                const binding = await result(tx.objectStore("bindings").get(context.workspace));
                if (!binding?.enabled ||
                    binding.version !== approval.snapshot.bindingVersion) {
                    event(tx, {
                        operation: action.id,
                        workspace: context.workspace,
                        kind: "denied",
                        detail: "Create capability was paused or changed after approval.",
                    });
                    await done;
                    throw new Error("Create capability changed after approval. Review the current binding.");
                }
                const proposal = await result(tx.objectStore("proposals").get(approval.snapshot.id));
                if (!proposal ||
                    canonical(snapshot(proposal, context, binding.version)) !==
                        canonical(approval.snapshot)) {
                    event(tx, {
                        operation: action.id,
                        workspace: context.workspace,
                        kind: "denied",
                        detail: "Proposal changed after approval. No provider call made.",
                    });
                    await done;
                    throw new Error("Proposal changed after approval. Review and approve the new version.");
                }
                if ((await result(tx.objectStore("actions").count())) >= 60)
                    throw new Error("The local lab is full. Reset it to start again.");
                tx.objectStore("actions").add(action);
                event(tx, {
                    operation: action.id,
                    workspace: context.workspace,
                    kind: "fenced",
                    detail: "One durable execution claim. Replay cannot acquire another.",
                });
            }
            else
                event(tx, {
                    operation: action.id,
                    workspace: context.workspace,
                    kind: "replay",
                    detail: "Existing execution record returned; no new provider create.",
                });
            await done;
        }
        catch (error) {
            try {
                tx.abort();
            }
            catch {
                /* already closed */
            }
            await done.catch(() => { });
            throw error;
        }
        if (existing)
            return existing;
        if (fault === "crash-after-fence")
            return this.finish(action.id, "uncertain", "Simulated interruption after fence, before any provider call.");
        try {
            const receipt = await this.provider.create(approval, fault);
            if (!(await this.provider.verify(approval, receipt)))
                return this.finish(action.id, "held", "Provider receipt differs from the approved payload.");
            return this.finish(action.id, "succeeded", "Provider receipt matches the approved snapshot.", receipt.id);
        }
        catch {
            return this.finish(action.id, "uncertain", "Provider outcome is unknown. Discover before considering another action.");
        }
    }
    async finish(operation, status, reason, receiptId) {
        const tx = this.db.transaction(["actions", "events"], "readwrite", {
            durability: "strict",
        });
        const done = committed(tx);
        const current = await result(tx.objectStore("actions").get(operation));
        if (!current) {
            tx.abort();
            await done.catch(() => { });
            throw new Error("Execution record is missing.");
        }
        // Success is terminal; a late observation cannot downgrade an acknowledged result.
        if (current.status === "succeeded") {
            await done;
            return current;
        }
        const next = {
            ...current,
            status,
            reason,
            ...(receiptId ? { receiptId } : {}),
        };
        tx.objectStore("actions").put(next);
        event(tx, {
            operation,
            workspace: current.workspace,
            kind: status,
            detail: reason,
        });
        await done;
        return next;
    }
    async reconcile(id, context) {
        const approval = await this.checkedApproval(id, context);
        const current = await read(this.db, "actions", approval.operation);
        if (!current)
            throw new Error("No execution fence exists. Execute the approved action first.");
        if (current.status === "succeeded")
            return current;
        const receipts = await this.provider.discover(approval.operation);
        if (receipts.length !== 1)
            return this.finish(approval.operation, "uncertain", receipts.length
                ? "Multiple provider matches; manual investigation required."
                : "No provider match. Fence retained; no automatic create retry.");
        const receipt = receipts[0];
        if (!(await this.provider.verify(approval, receipt)))
            return this.finish(approval.operation, "held", "Discovered receipt differs from the approved payload.");
        return this.finish(approval.operation, "succeeded", "Recovered the existing provider receipt without another create.", receipt.id);
    }
    async events(workspace) {
        return (await all(this.db, "events")).filter((row) => row.workspace === workspace);
    }
    async actions(workspace) {
        return (await all(this.db, "actions")).filter((row) => row.workspace === workspace);
    }
}
