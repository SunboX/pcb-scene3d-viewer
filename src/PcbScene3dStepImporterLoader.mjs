/**
 * Loads the reader functions of the installed Trislate package on pages without
 * Web Workers.
 */
export class PcbScene3dStepImporterLoader {
    /** @type {Map<string, Promise<Record<string, any>>>} */
    static #cachedImports = new Map()

    /**
     * Imports the package module and checks that it can read STEP files.
     * @param {{ moduleUrl: string, loadModule?: (url: string) => Promise<Record<string, any>> }} options Loader options.
     * @returns {Promise<Record<string, any>>} Module with the reader functions.
     */
    static async load(options) {
        const moduleUrl = PcbScene3dStepImporterLoader.#moduleUrl(options)
        const loadModule =
            options?.loadModule ||
            ((url) => PcbScene3dStepImporterLoader.#importModule(url))
        const importer = await loadModule(moduleUrl)
        if (typeof importer?.ReadStepFile !== 'function') {
            throw new Error('The STEP importer module exports no ReadStepFile.')
        }

        return importer
    }

    /**
     * Loads one importer per module URL and evicts rejected attempts.
     * @param {{ moduleUrl: string, loadModule?: (url: string) => Promise<Record<string, any>> }} options Loader options.
     * @returns {Promise<Record<string, any>>} Cached module with the reader functions.
     */
    static async loadCached(options) {
        const cachedImports = PcbScene3dStepImporterLoader.#cachedImports
        const moduleUrl = PcbScene3dStepImporterLoader.#moduleUrl(options)
        let pendingImport = cachedImports.get(moduleUrl)
        if (!pendingImport) {
            pendingImport = PcbScene3dStepImporterLoader.load(options)
            cachedImports.set(moduleUrl, pendingImport)
        }

        try {
            return await pendingImport
        } catch (error) {
            if (cachedImports.get(moduleUrl) === pendingImport) {
                cachedImports.delete(moduleUrl)
            }
            throw error
        }
    }

    /**
     * Returns the required module URL.
     * @param {{ moduleUrl?: string }} options Loader options.
     * @returns {string}
     */
    static #moduleUrl(options) {
        const moduleUrl = String(options?.moduleUrl || '')
        if (!moduleUrl) {
            throw new TypeError('STEP importer module URL is required.')
        }
        return moduleUrl
    }

    /**
     * Dynamically imports one browser module URL.
     * @param {string} url Module URL.
     * @returns {Promise<Record<string, any>>} Imported namespace.
     */
    static async #importModule(url) {
        return await import(url)
    }
}

Object.freeze(PcbScene3dStepImporterLoader.prototype)
Object.freeze(PcbScene3dStepImporterLoader)
