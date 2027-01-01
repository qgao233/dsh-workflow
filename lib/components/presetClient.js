let cached = null;
export function fetchPresetCatalog(force = false) {
    if (cached === null || force) {
        cached = fetch('/dsh-workflow/presets', { method: 'GET' })
            .then(async (res) => {
            const data = (await res.json().catch(() => ({})));
            if (!res.ok || !Array.isArray(data.presets)) {
                throw new Error(data.error ?? `HTTP ${res.status}`);
            }
            return { presets: data.presets, diagnostics: Array.isArray(data.diagnostics) ? data.diagnostics : [] };
        })
            .catch((error) => {
            cached = null;
            throw error instanceof Error ? error : new Error(String(error));
        });
    }
    return cached;
}
export async function savePreset(presetId, edit, options = {}) {
    const res = await fetch('/dsh-workflow/presets', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ presetId, edit, ...options }),
    });
    const data = (await res.json().catch(() => ({})));
    if (!res.ok || data.ok !== true || data.preset === undefined) {
        return { ok: false, error: data.error ?? `HTTP ${res.status}`, ...(data.code === undefined ? {} : { code: data.code }) };
    }
    cached = null;
    return { ok: true, preset: data.preset };
}
export async function resetPreset(presetId) {
    const res = await fetch('/dsh-workflow/presets', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ presetId, reset: true }),
    });
    const data = (await res.json().catch(() => ({})));
    if (!res.ok || data.ok !== true)
        return { ok: false, error: data.error ?? `HTTP ${res.status}` };
    cached = null;
    return { ok: true };
}
