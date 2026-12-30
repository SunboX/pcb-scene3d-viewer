/**
 * Copies records across untrusted viewer boundaries without invoking accessors.
 */
export class PcbScene3dDescriptorSafeRecord {
    /**
     * Copies enumerable own data properties without invoking accessors.
     * @param {unknown} value Record candidate.
     * @returns {Record<string, unknown>}
     */
    static copy(value) {
        if (!value || typeof value !== 'object') return {}
        let descriptors
        try {
            descriptors = Object.getOwnPropertyDescriptors(value)
        } catch {
            return {}
        }

        const result = {}
        for (const key of Reflect.ownKeys(descriptors)) {
            const descriptor = descriptors[key]
            if (
                typeof key !== 'string' ||
                descriptor.enumerable !== true ||
                !Object.hasOwn(descriptor, 'value')
            ) {
                continue
            }
            Object.defineProperty(result, key, {
                configurable: true,
                enumerable: true,
                value: descriptor.value,
                writable: true
            })
        }
        return result
    }

    /**
     * Copies a dense ordinary array without invoking element accessors.
     * @param {unknown} value Array candidate.
     * @returns {unknown[]}
     */
    static array(value) {
        let descriptors
        let prototype
        try {
            if (!Array.isArray(value)) return []
            descriptors = Object.getOwnPropertyDescriptors(value)
            prototype = Object.getPrototypeOf(value)
        } catch {
            return []
        }
        const length = descriptors.length?.value
        if (
            prototype !== Array.prototype ||
            !Number.isSafeInteger(length) ||
            length < 0
        ) {
            return []
        }

        const result = new Array(length)
        for (let index = 0; index < length; index += 1) {
            const descriptor = descriptors[String(index)]
            if (
                !descriptor ||
                descriptor.enumerable !== true ||
                !Object.hasOwn(descriptor, 'value')
            ) {
                return []
            }
            result[index] = descriptor.value
        }
        return result
    }
}
