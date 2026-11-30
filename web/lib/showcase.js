import { SupportWorkflow, steps, } from "./orchestration.js";
const labels = {
    intake: "Receive request",
    context: "Gather context",
    proposal: "Prepare proposed ticket",
    approval: "Human review",
    execute: "Create ticket",
    verify: "Verify receipt",
    record: "Record outcome",
};
const descriptions = {
    intake: "Incoming support request",
    context: "Find the relevant policy",
    proposal: "Build the follow-up payload",
    approval: "Approve or stop with a reason",
    execute: "Create the approved follow-up",
    verify: "Compare actual receipt and approval",
    record: "Save the verified business output",
};
function el(id) {
    return document.getElementById(id);
}
function node(tag, text, className) {
    const value = document.createElement(tag);
    if (text !== undefined)
        value.textContent = text;
    if (className)
        value.className = className;
    return value;
}
let workflow, run, selected = "approval", busy = false;
const buttons = [
    "approve",
    "reject",
    "execute",
    "recover",
    "resume",
    "verify",
    "record",
    "escalate",
];
const status = (value) => value === "done" ? "Completed" : value === "pending" ? "Not started" : value;
function finalStatus(value) {
    return value.closure
        ? "Escalated"
        : value.outcome
            ? "Completed"
            : value.nodes.approval.status === "rejected"
                ? "Rejected"
                : value.nodes.execute.status === "uncertain"
                    ? "Needs recovery"
                    : Object.values(value.nodes).some((n) => n.status === "held")
                        ? "Held for review"
                        : value.nodes.approval.status === "waiting"
                            ? "Waiting for review"
                            : "In progress";
}
function inspector() {
    if (!run)
        return;
    const current = run.nodes[selected];
    el("step-number").textContent =
        `${steps.indexOf(selected) + 1} / ${steps.length}`;
    el("step-title").textContent = labels[selected];
    el("step-status").textContent = status(current.status);
    el("step-status").dataset.state = current.status;
    el("step-reason").textContent = current.reason;
    el("step-input").textContent = JSON.stringify(current.input ?? null, null, 2);
    el("step-output").textContent = JSON.stringify(current.output ?? null, null, 2);
    const content = el("step-content");
    content.replaceChildren();
    const add = (title, text) => {
        content.append(node("h4", title), node("p", text, "value"));
    };
    if (selected === "intake")
        add(run.request.account, run.request.text);
    if (selected === "context" && current.output) {
        const value = current.output;
        add("Relevant policy", value.policy);
        add("Routing owner", value.owner);
    }
    if (selected === "proposal" || selected === "approval") {
        const proposal = run.nodes.proposal.output;
        add("Proposed ticket", proposal.intent.title);
        add("Description", proposal.intent.description);
        add("Priority", proposal.intent.priority);
    }
    if (selected === "execute" && current.output) {
        const action = current.output;
        add("Execution result", action.receiptId || action.reason);
    }
    if (selected === "verify" && run.receipt) {
        add("Verified ticket", run.receipt.id);
        add("Payload", run.receipt.intent.title);
    }
    if (selected === "record" && run.outcome)
        add("Recorded outcome", `${run.outcome.ticketId} · ${run.outcome.title}`);
}
async function render() {
    if (!run)
        return;
    el("escalation-feedback").textContent = "";
    el("escalation-reason").removeAttribute("aria-invalid");
    el("run-view").hidden = false;
    el("run-title").textContent = `${run.request.account} · support follow-up`;
    el("run-subtitle").textContent =
        `${run.request.id} / ${new Date(run.createdAt).toLocaleString()}`;
    el("run-status").textContent = finalStatus(run);
    el("notice").textContent =
        `Saved · ${finalStatus(run)}. Select a step to see its details.`;
    el("map").replaceChildren();
    for (const step of steps) {
        const state = run.nodes[step], li = node("li"), button = node("button");
        li.dataset.state = state.status;
        button.type = "button";
        button.setAttribute("aria-pressed", String(step === selected));
        button.setAttribute("aria-label", `${labels[step]}: ${status(state.status)}`);
        const text = node("span");
        text.append(node("strong", labels[step]), node("small", descriptions[step]));
        const badge = node("span", status(state.status), "status");
        badge.dataset.state = state.status;
        button.append(node("span", state.status === "done" ? "✓" : String(steps.indexOf(step) + 1), "number"), text, badge);
        button.addEventListener("click", () => {
            selected = step;
            void render();
        });
        li.append(button);
        el("map").append(li);
    }
    el("stop-branch").hidden = run.nodes.approval.status !== "rejected";
    el("calls").textContent = String(await workflow.calls(run));
    el("completed").textContent =
        `${steps.filter((step) => run.nodes[step].status === "done").length} / 7`;
    inspector();
    for (const id of buttons)
        el(id).hidden = true;
    el("escalation").hidden = true;
    el("action-proposal").textContent = run.nodes.proposal.output.intent.title;
    const approval = run.nodes.approval.status, execution = run.nodes.execute.status;
    document.querySelector(".reject").hidden =
        approval !== "waiting";
    let title = "Workflow stopped", help = "The recorded reason is visible in the step inspector. Start another request to try a different decision.";
    if (run.closure) {
        title = "Closed for manual review";
        help = run.closure.reason;
    }
    else if (approval === "waiting") {
        el("approve").hidden = false;
        el("reject").hidden = false;
        title = "Review the proposed ticket";
        help =
            "Inspect the request and policy, then approve this exact ticket or stop with a reason.";
    }
    else if (approval === "done" && execution === "waiting") {
        el("execute").hidden = false;
        title = "Create the approved follow-up";
        help = "Create the ticket from the proposal you approved.";
    }
    else if (execution === "running") {
        el("resume").hidden = false;
        el("recover").hidden = false;
        title = "Execution was interrupted";
        help = "Resume the interrupted step or look up its existing result.";
    }
    else if (execution === "uncertain" ||
        execution === "held" ||
        run.nodes.verify.status === "held") {
        el("recover").hidden = execution === "done";
        el("escalation").hidden = false;
        el("escalate").hidden = false;
        title =
            execution === "held" || run.nodes.verify.status === "held"
                ? "Ticket details need review"
                : "The response is missing";
        help =
            execution === "held" || run.nodes.verify.status === "held"
                ? "The ticket differs from what was approved. Record a reason to close this run for manual review."
                : "Find the existing ticket to continue, or close this run for manual review.";
    }
    else if (run.nodes.verify.status === "waiting") {
        el("verify").hidden = false;
        title = "Verify the actual receipt";
        help = "Check that the created ticket matches what you approved.";
    }
    else if (run.nodes.record.status === "waiting") {
        el("record").hidden = false;
        title = "Record the confirmed outcome";
        help = "Save the verified ticket as the output of this workflow.";
    }
    else if (run.outcome) {
        title = "Follow-up coordinated";
        help =
            "The request reached a verified, recorded ticket. Inspect any step or try the lost-response scenario.";
    }
    el("action-title").textContent = title;
    el("action-help").textContent = help;
    el("outcome").hidden = !run.outcome && !run.closure;
    if (run.closure) {
        el("outcome-title").textContent = "Saved for manual review";
        el("outcome-description").textContent = run.closure.reason;
    }
    if (run.outcome) {
        el("outcome-title").textContent = run.outcome.title;
        el("outcome-description").textContent =
            `${run.outcome.ticketId} · ${run.outcome.account} · ${run.outcome.priority} priority · verified and recorded`;
    }
    el("timeline").replaceChildren();
    for (const entry of run.events) {
        const li = node("li");
        li.append(node("time", new Date(entry.at).toLocaleTimeString()), node("span", `${labels[entry.step]} — ${entry.detail}`));
        el("timeline").append(li);
    }
    await history();
}
async function history() {
    const rows = await workflow.list();
    el("history").replaceChildren();
    if (!rows.length)
        el("history").append(node("p", "No runs yet. Start a request above.", "muted"));
    for (const row of rows) {
        const button = node("button", `${row.request.account} · ${finalStatus(row)}`);
        button.type = "button";
        button.append(node("small", `${row.request.id} / ${new Date(row.createdAt).toLocaleString()}`));
        button.addEventListener("click", () => {
            void act(async () => {
                run = await workflow.get(row.id);
                selected = "approval";
                const url = new URL(location.href);
                url.searchParams.set("run", row.id);
                window.history.replaceState(null, "", url);
            });
        });
        el("history").append(button);
    }
}
async function act(fn) {
    if (busy)
        return;
    busy = true;
    document
        .querySelectorAll("button")
        .forEach((button) => (button.disabled = true));
    try {
        await fn();
        el("notice").textContent = run
            ? `Saved · ${finalStatus(run)}. Select a step to see its details.`
            : "Ready.";
        await render();
    }
    catch (error) {
        el("notice").textContent =
            error instanceof Error
                ? error.message
                : "The local workflow could not continue.";
    }
    finally {
        busy = false;
        document
            .querySelectorAll("button")
            .forEach((button) => (button.disabled = false));
    }
}
el("start-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void act(async () => {
        const fault = el("scenario").value;
        run = await workflow.start(el("request").value, fault);
        selected = "approval";
        const url = new URL(location.href);
        url.searchParams.set("run", run.id);
        window.history.replaceState(null, "", url);
    }).then(() => {
        if (run) {
            el("action-title").focus({ preventScroll: true });
            el("decision").scrollIntoView({ block: "start", behavior: "instant" });
        }
    });
});
el("escalation-reason").addEventListener("input", () => {
    if (el("escalation-reason").value.trim()) {
        el("escalation-reason").removeAttribute("aria-invalid");
        el("escalation-feedback").textContent = "";
    }
});
for (const id of buttons)
    el(id).addEventListener("click", () => {
        if (id === "escalate" &&
            !el("escalation-reason").value.trim()) {
            el("escalation-feedback").textContent =
                "Add a reason before closing this run.";
            el("escalation-reason").setAttribute("aria-invalid", "true");
            el("escalation-reason").focus();
            return;
        }
        void act(async () => {
            if (!run)
                return;
            if (id === "approve") {
                run = await workflow.approve(run.id);
                selected = "execute";
            }
            else if (id === "reject") {
                run = await workflow.reject(run.id, el("reject-reason").value);
                selected = "approval";
            }
            else if (id === "execute" || id === "resume") {
                run = await workflow.execute(run.id);
                selected = "execute";
            }
            else if (id === "recover") {
                run = await workflow.recover(run.id);
                selected = run.nodes.execute.status === "done" ? "verify" : "execute";
            }
            else if (id === "verify") {
                run = await workflow.verify(run.id);
                selected = "verify";
            }
            else if (id === "escalate") {
                run = await workflow.escalate(run.id, el("escalation-reason").value);
                selected = "record";
            }
            else if (id === "record") {
                run = await workflow.record(run.id);
                selected = "record";
            }
        });
    });
async function start() {
    try {
        workflow = await SupportWorkflow.open();
        const id = new URL(location.href).searchParams.get("run");
        if (id) {
            run = await workflow.get(id);
            await render();
        }
        else
            await history();
    }
    catch (error) {
        el("notice").textContent =
            error instanceof Error ? error.message : "Local storage is unavailable.";
        el("start").disabled = true;
    }
}
window.addEventListener("pagehide", (event) => {
    if (!event.persisted)
        workflow?.close();
});
window.addEventListener("focus", () => {
    if (workflow && !busy && run)
        void act(async () => {
            run = await workflow.get(run.id);
        });
});
void start();
