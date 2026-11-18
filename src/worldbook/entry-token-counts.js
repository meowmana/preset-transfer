export async function countEntryTokens(entries, countTokens, onCount, isCurrent = () => true) {
    if (typeof countTokens !== 'function') return;
    for (let i = 0; i < entries.length; i++) {
        let tokens;
        try {
            tokens = await countTokens(String(entries[i]?.content ?? ''));
        } catch {
            return;
        }
        if (!isCurrent()) return;
        if (Number.isFinite(tokens)) onCount(i, tokens);
    }
}
