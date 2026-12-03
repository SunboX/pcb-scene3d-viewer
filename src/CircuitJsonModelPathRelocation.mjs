/**
 * Derives fallback locations for a project-relative model path whose authored
 * project directory is not the directory that actually holds the model files.
 *
 * A board opened from a copied or archived sub-folder of its project (for
 * example a KiCad backup archive stored inside the project) keeps references
 * such as `project/backups/copy/models/part.step`, while the referenced file
 * lives at `project/models/part.step`. The authored path is split into an
 * unknown project directory and an unknown project-relative tail, so the
 * candidates keep the tail as long as possible and, for each tail, try the
 * nearest enclosing directory first.
 */
export class CircuitJsonModelPathRelocation {
    /**
     * Returns ordered relocation candidates for one slash-separated path,
     * excluding the path itself.
     * @param {string} path Project-relative model path.
     * @returns {string[]}
     */
    static candidates(path) {
        const value = String(path || '').trim()
        // URLs and absolute or data references are never relocated.
        if (!value || /^(?:[a-z][a-z\d+.-]*:|\/)/iu.test(value)) return []

        const segments = value.split('/').filter(Boolean)
        if (segments.some((segment) => segment === '..' || segment === '.')) {
            return []
        }

        const candidates = []
        const seen = new Set([segments.join('/')])
        // `tailStart` marks where the kept project-relative tail begins; the
        // file name itself is always kept.
        for (let tailStart = 1; tailStart < segments.length; tailStart += 1) {
            const tail = segments.slice(tailStart)
            // `prefixLength` keeps an enclosing directory; nearest first.
            for (
                let prefixLength = tailStart - 1;
                prefixLength >= 0;
                prefixLength -= 1
            ) {
                const candidate = [
                    ...segments.slice(0, prefixLength),
                    ...tail
                ].join('/')
                if (!seen.has(candidate)) {
                    seen.add(candidate)
                    candidates.push(candidate)
                }
            }
        }
        return candidates
    }
}
