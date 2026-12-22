import { PcbScene3dModelContent } from './PcbScene3dModelContent.mjs'
import { PcbScene3dModelIdentity } from './PcbScene3dModelIdentity.mjs'

const RESOURCE_FIELDS = [
    'resources',
    'relatedFiles',
    'assets',
    'files',
    'externalBuffers',
    'bufferFiles'
]

/**
 * Finds the material files of OBJ models. The `mtllib` statement of a model
 * names them, relative to the folder that holds the model.
 */
export class PcbScene3dModelMaterialFiles {
    /**
     * Hands the material files of a session to the OBJ models of a scene. Only
     * the content of a model tells which of them it uses, so every model gets
     * all of them and picks its own when it is read.
     * @param {object} sceneDescription Scene description.
     * @param {object[]} [sessionAssets] Files of the session.
     * @returns {object} Scene description, the given one when nothing changes.
     */
    static attach(sceneDescription, sessionAssets = []) {
        const materialFiles = (
            Array.isArray(sessionAssets) ? sessionAssets : []
        ).filter(PcbScene3dModelMaterialFiles.#isMaterialFile)
        if (!materialFiles.length) return sceneDescription

        const attached = {}
        const boardModel = sceneDescription?.boardAssemblyModel
        if (PcbScene3dModelMaterialFiles.#isObjModel(boardModel)) {
            attached.boardAssemblyModel =
                PcbScene3dModelMaterialFiles.#withFiles(
                    boardModel,
                    materialFiles
                )
        }
        for (const field of ['components', 'externalPlacements']) {
            const rows = sceneDescription?.[field]
            if (
                Array.isArray(rows) &&
                rows.some((row) =>
                    PcbScene3dModelMaterialFiles.#isObjModel(row?.externalModel)
                )
            ) {
                attached[field] = rows.map((row) =>
                    PcbScene3dModelMaterialFiles.#isObjModel(row?.externalModel)
                        ? {
                              ...row,
                              externalModel:
                                  PcbScene3dModelMaterialFiles.#withFiles(
                                      row.externalModel,
                                      materialFiles
                                  )
                          }
                        : row
                )
            }
        }
        return Object.keys(attached).length
            ? { ...sceneDescription, ...attached }
            : sceneDescription
    }

    /**
     * Finds the files that one `mtllib` statement names. Names with spaces and
     * lists of names look alike, so the whole statement counts as one name
     * first.
     * @param {object} model OBJ model metadata.
     * @param {string} statement Text behind `mtllib`.
     * @returns {object[]} Attached files in the order of the statement.
     */
    static forStatement(model, statement) {
        const text = String(statement || '')
            .trim()
            .replace(/^(['"])(.*)\1$/u, '$2')
        const single = PcbScene3dModelMaterialFiles.find(model, text)
        if (single) return [single]

        return text
            .split(/\s+/u)
            .map((name) => PcbScene3dModelMaterialFiles.find(model, name))
            .filter(Boolean)
    }

    /**
     * Finds one attached file by the name that a model gives it.
     * @param {object} model OBJ model metadata.
     * @param {string} reference Name of the file in the model.
     * @returns {object | null}
     */
    static find(model, reference) {
        const name = PcbScene3dModelMaterialFiles.#normalize(reference)
        if (!name) return null

        const files = PcbScene3dModelMaterialFiles.#attachedFiles(model).map(
            (file) => ({
                file,
                path: PcbScene3dModelMaterialFiles.#normalize(
                    PcbScene3dModelIdentity.projectPath(file)
                ),
                given: PcbScene3dModelMaterialFiles.#normalize(
                    file?.uri || file?.name || file?.file?.name
                ),
                isLinked: Boolean(file?.uri)
            })
        )
        // A file without a path of its own was attached under the name that
        // the model gives it, or under its bare file name.
        const linked = files.filter((entry) => entry.isLinked || !entry.path)
        const located = files.filter((entry) => entry.path)

        return (
            PcbScene3dModelMaterialFiles.#pick(linked, 'given', name) ||
            PcbScene3dModelMaterialFiles.#pick(
                linked,
                'given',
                PcbScene3dModelMaterialFiles.#baseName(name)
            ) ||
            PcbScene3dModelMaterialFiles.#paths(model, reference)
                .map((path) =>
                    PcbScene3dModelMaterialFiles.#pick(located, 'path', path)
                )
                .find(Boolean) ||
            null
        )
    }

    /**
     * Lists the places where a named file can lie. Files that were chosen one
     * by one have no folders. A name that leads out of the project, such as an
     * absolute path, says nothing about the project. In both cases the file
     * belongs beside the model.
     * @param {object} model OBJ model metadata.
     * @param {string} reference Name of the file in the model.
     * @returns {string[]} Paths, the most exact one first.
     */
    static #paths(model, reference) {
        const modelPath = PcbScene3dModelMaterialFiles.#normalize(
            PcbScene3dModelIdentity.projectPath(model) || model?.name
        )
        const folder = modelPath.slice(0, modelPath.lastIndexOf('/') + 1)
        const inside = PcbScene3dModelContent.safeProjectPath(reference, folder)
        const beside =
            folder +
            PcbScene3dModelMaterialFiles.#baseName(
                PcbScene3dModelMaterialFiles.#normalize(reference)
            )

        if (!inside) return [beside]
        return folder ? [inside] : [inside, beside]
    }

    /**
     * Picks the entry with one path. Another case counts only when it leaves
     * no choice.
     * @param {{ file: object, path: string, given: string }[]} entries Attached files.
     * @param {'path' | 'given'} key Compared property.
     * @param {string} path Wanted path.
     * @returns {object | null}
     */
    static #pick(entries, key, path) {
        const exact = entries.find((entry) => entry[key] === path)
        if (exact) return exact.file

        const folded = entries.filter(
            (entry) => entry[key].toLowerCase() === path.toLowerCase()
        )
        return new Set(folded.map((entry) => entry[key])).size === 1
            ? folded[0].file
            : null
    }

    /**
     * Collects the files that are attached to a model.
     * @param {object} model Model metadata.
     * @returns {object[]}
     */
    static #attachedFiles(model) {
        return RESOURCE_FIELDS.flatMap((field) => {
            const value = model?.[field]
            if (Array.isArray(value)) return value
            if (!value || typeof value !== 'object') return []
            return Object.entries(value).map(([name, entry]) =>
                typeof entry === 'string'
                    ? { name, payloadText: entry }
                    : { name, ...(entry || {}) }
            )
        })
    }

    /**
     * Attaches material files to one model.
     * @param {object} model OBJ model metadata.
     * @param {object[]} materialFiles Material files of the session.
     * @returns {object}
     */
    static #withFiles(model, materialFiles) {
        return {
            ...model,
            relatedFiles: [
                ...PcbScene3dModelMaterialFiles.#attachedFiles({
                    relatedFiles: model.relatedFiles
                }),
                ...materialFiles
            ]
        }
    }

    /**
     * Returns whether a model is an OBJ model.
     * @param {object | null | undefined} model Model metadata.
     * @returns {boolean}
     */
    static #isObjModel(model) {
        return String(model?.format || '').toLowerCase() === 'obj'
    }

    /**
     * Returns whether a file holds OBJ materials.
     * @param {object} file File of the session.
     * @returns {boolean}
     */
    static #isMaterialFile(file) {
        return [file?.relativePath, file?.name].some((name) =>
            /\.mtl$/iu.test(String(name || '').trim())
        )
    }

    /**
     * Normalizes separators and empty segments of a path or URL.
     * @param {unknown} value Path candidate.
     * @returns {string}
     */
    static #normalize(value) {
        const text = String(value || '')
            .trim()
            .replaceAll('\\', '/')
        return (/^https?:/iu.test(text) ? text.split(/[?#]/u)[0] : text)
            .split('/')
            .filter((part) => part && part !== '.')
            .join('/')
    }

    /**
     * Returns the file name of a normalized path.
     * @param {string} path Normalized path.
     * @returns {string}
     */
    static #baseName(path) {
        return path.slice(path.lastIndexOf('/') + 1)
    }
}
