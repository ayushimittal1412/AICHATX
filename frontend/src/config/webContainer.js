import { WebContainer } from '@webcontainer/api'

const singletonKey = Symbol.for('aichatx.webcontainer.singleton')
const singleton = globalThis[singletonKey] || (globalThis[singletonKey] = {
    instance: null,
    promise: null
})

export const getWebContainer = () => {
    if (singleton.instance) return Promise.resolve(singleton.instance)

    if (!singleton.promise) {
        singleton.promise = WebContainer.boot({ coep: 'require-corp' }).then(instance => {
            singleton.instance = instance
            return instance
        })
    }

    return singleton.promise
}
