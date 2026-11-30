import { watch } from 'vue'
import { defineNuxtPlugin, useRuntimeConfig } from 'nuxt/app'
import { useAtprotoSession } from '#imports'
import { startActorDesktopStream } from './utils/utilAtprotoApplicationStates'

export default defineNuxtPlugin({
  name: 'desktop-plugin-atproto-jetstream',
  dependsOn: ['desktop-plugin-atproto'],
  async setup(nuxt) {
    nuxt.hook('app:mounted', () => {
      const runtimeConfig = useRuntimeConfig()
      const { isLogged, session } = useAtprotoSession()
      const jetstream = runtimeConfig.public.desktop.atprotoJetstream ?? {}

      let stop: (() => void) | null = null

      const connect = () => {
        stop?.()
        stop = null

        const did = isLogged.value
          ? session.value?.did ?? session.value?.sub
          : undefined

        if (did) {
          stop = startActorDesktopStream(did)
          return
        }

        if (jetstream.startOwnerDesktopStreamOnMounted) {
          startActorDesktopStream(
            runtimeConfig.public.desktop.atprotoDesktop.owner.did
          )
        }
      }

      watch(
        () => (isLogged.value ? session.value?.did ?? session.value?.sub : null),
        connect,
        { immediate: true }
      )
    })
  },
})
