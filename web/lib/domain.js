export function validateIntent(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
        throw new Error("A structured proposal is required.");
    const value = raw;
    if (Object.keys(value).sort().join(",") !== "description,priority,title")
        throw new Error("Unexpected proposal fields.");
    if (typeof value.title !== "string" ||
        !value.title.trim() ||
        value.title.length > 120)
        throw new Error("Title must contain 1–120 characters.");
    if (typeof value.description !== "string" ||
        !value.description.trim() ||
        value.description.length > 500)
        throw new Error("Description must contain 1–500 characters.");
    if (value.priority !== "normal" && value.priority !== "high")
        throw new Error("Unsupported priority.");
    return {
        title: value.title.trim(),
        description: value.description.trim(),
        priority: value.priority,
    };
}
export function canonical(value) {
    if (value === null || typeof value === "string" || typeof value === "boolean")
        return JSON.stringify(value);
    if (typeof value === "number" && Number.isFinite(value))
        return JSON.stringify(value);
    if (Array.isArray(value))
        return "[" + value.map(canonical).join(",") + "]";
    if (value && typeof value === "object") {
        const record = value;
        return ("{" +
            Object.keys(record)
                .sort()
                .map((key) => JSON.stringify(key) + ":" + canonical(record[key]))
                .join(",") +
            "}");
    }
    throw new Error("Only finite JSON values can be approved.");
}
export async function digest(value) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(value)));
    return [...new Uint8Array(bytes)]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
}
export function validateContext(context) {
    if (context.actor !== "demo-operator" ||
        !["northstar", "fieldnote"].includes(context.workspace))
        throw new Error("Unknown simulated operator context.");
}
export function snapshot(proposal, context, bindingVersion = 1) {
    validateContext(context);
    if (proposal.workspace !== context.workspace)
        throw new Error("Workspace scope does not match the proposal.");
    if (!Number.isSafeInteger(proposal.version) ||
        proposal.version < 1 ||
        !proposal.id)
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
export function receiptMatches(receipt, approval) {
    return (receipt.operation === approval.operation &&
        receipt.workspace === approval.snapshot.workspace &&
        receipt.hash === approval.hash &&
        canonical(receipt.intent) === canonical(approval.snapshot.intent));
}
