import { PcbScene3dModelContent } from './PcbScene3dModelContent.mjs'

/**
 * Recognizes the pointers that Git LFS leaves in place of files that it stores
 * elsewhere. A ZIP archive or a folder made without Git LFS holds them instead
 * of the models, and no importer can tell its user why it finds nothing.
 */
export class PcbScene3dGitLfsPointer {
    /**
     * Longest pointer that the Git LFS specification allows, in bytes.
     * @type {number}
     */
    static #MAX_BYTES = 1024

    /**
     * First line of a pointer, with the two names of the specification.
     * @type {RegExp}
     */
    static #VERSION =
        /^version https:\/\/(?:git-lfs|hawser)\.github\.com\/spec\/v1\r?\n/u

    /**
     * Rejects model content that is a pointer.
     * @param {string | Uint8Array} content Text or bytes of a model file.
     * @returns {void}
     * @throws {Error} When the content is a pointer. The message names the remedy.
     */
    static assertContent(content) {
        const size = PcbScene3dGitLfsPointer.#storedSize(content)
        if (size === null) return

        throw new Error(
            'This file is a Git LFS pointer, not a 3D model. It stands for ' +
                size +
                ' bytes kept by Git LFS; fetch them with "git lfs pull" and ' +
                'open the project again.'
        )
    }

    /**
     * Rejects a model that holds a pointer. Only content of the size of a
     * pointer is read, and nothing is fetched.
     * @param {object | null} model External model metadata.
     * @returns {Promise<void>}
     * @throws {Error} When the content is a pointer. The message names the file.
     */
    static async assertModel(model) {
        const size = PcbScene3dModelContent.localSize(model)
        if (!size || size > PcbScene3dGitLfsPointer.#MAX_BYTES) return

        PcbScene3dGitLfsPointer.assertModelContent(
            model,
            await PcbScene3dModelContent.bytes(model)
        )
    }

    /**
     * Rejects the content of a model when it is a pointer.
     * @param {{ format?: string, name?: string, relativePath?: string } | null} model Model that the content belongs to.
     * @param {string | Uint8Array} content Text or bytes of its file.
     * @returns {void}
     * @throws {Error} When the content is a pointer. The message names the file.
     */
    static assertModelContent(model, content) {
        try {
            PcbScene3dGitLfsPointer.assertContent(content)
        } catch (error) {
            throw new Error(
                String(model?.format || 'Model').toUpperCase() +
                    ' import failed for ' +
                    String(model?.name || model?.relativePath || 'model') +
                    ': ' +
                    error.message,
                { cause: error }
            )
        }
    }

    /**
     * Reads the size of the file that a pointer stands for.
     * @param {string | Uint8Array} content Text or bytes of a file.
     * @returns {number | null} Size in bytes, or null when the file is no pointer.
     */
    static #storedSize(content) {
        const length = content?.length || 0
        if (!length || length > PcbScene3dGitLfsPointer.#MAX_BYTES) return null

        const text =
            typeof content === 'string'
                ? content
                : new TextDecoder().decode(content)
        const size = /^size (0|[1-9][0-9]*)\r?$/mu.exec(text)
        return PcbScene3dGitLfsPointer.#VERSION.test(text) &&
            /^oid sha256:[0-9a-f]{64}\r?$/mu.test(text) &&
            size
            ? Number(size[1])
            : null
    }
}
