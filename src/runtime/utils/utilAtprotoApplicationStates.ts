import { useApplicationManager } from '@owdproject/nuxt/runtime/composables/useApplicationManager'
import { useApplicationMetaStore } from '@owdproject/nuxt/runtime/stores/storeApplicationMeta'
import { useDesktopStore } from '@owdproject/nuxt/runtime/stores/storeDesktop'
import { useRuntimeConfig } from 'nuxt/app'

function decodeRecordKeyPart(value: string) {
  try {
    return decodeURIComponent(String(value).replace(/~/g, '%'))
  } catch {
    return value
  }
}

/**
 * The OWD persistence module writes application records with the rkey
 * "<desktopId>:<encodedAppId>". Older layouts used "<desktopId>/<appId>".
 */
function resolveApplicationId(rkey: string | undefined) {
  if (typeof rkey !== 'string' || rkey.length === 0) return undefined
  const colon = rkey.indexOf(':')
  const raw = colon >= 0 ? rkey.slice(colon + 1) : rkey.split('/').pop()
  return raw ? decodeRecordKeyPart(raw) : undefined
}

function getJetstreamUrl(host: string, actorDid: string) {
  const url = new URL('subscribe', `wss://${host}`)
  url.searchParams.append('wantedDids', actorDid)
  url.searchParams.append('wantedCollections', 'org.owdproject.desktop')
  url.searchParams.append(
    'wantedCollections',
    'org.owdproject.application.windows'
  )
  url.searchParams.append(
    'wantedCollections',
    'org.owdproject.application.meta'
  )
  return url.toString()
}

/**
 * Load actor desktop
 *
 * @param actorDid
 * @returns a cleanup function that closes the stream
 */
export function startActorDesktopStream(actorDid: string): () => void {
  if (!actorDid) return () => {}

  const applicationManager = useApplicationManager()
  const runtimeConfig = useRuntimeConfig()

  let ws: WebSocket | null = null

  const handleMessage = (event: MessageEvent) => {
    try {
      const data = JSON.parse(event.data)
      const record = data.commit.record ?? {}
      const { $type, ...state } = record

      let applicationController
      let atprotoApplicationId

      switch (data.commit.collection) {
        case 'org.owdproject.desktop':
          useDesktopStore().$patch(state)
          break
        case 'org.owdproject.application.windows':
          atprotoApplicationId = resolveApplicationId(data.commit.rkey)

          // get the application controller by its id
          applicationController = atprotoApplicationId
            ? applicationManager.getAppById(atprotoApplicationId)
            : undefined

          // if the application doesn't exist, exit early
          if (!applicationController) {
            return
          }

          const windows = record.windows ?? {}
          const isApplicationNowRunning = Object.keys(windows).length > 0

          applicationController.setRunning(isApplicationNowRunning)

          let windowController

          // iterate through all windows in the received remote state
          for (const windowId in windows) {
            // try to find an existing local window controller
            windowController = applicationController.getWindowById(windowId)

            if (!windowController) {
              // if the window doesn't exist locally, create it
              return applicationController.openWindow(
                windows[windowId].model,
                windows[windowId],
                {
                  isRestoring: true
                }
              )
            } else {
              // if the window exists, update its state with the remote one
              windowController.setState(windows[windowId].state)
            }
          }

          // second loop: close any local windows that are not in the remote state anymore
          for (const windowId of applicationController.windows.keys()) {
            if (!windows[windowId]) {
              // the window is no longer present remotely, so close it locally
              applicationController.closeWindow(windowId)
            }
          }

          break
        case 'org.owdproject.application.meta':
          atprotoApplicationId = resolveApplicationId(data.commit.rkey)

          if (atprotoApplicationId) {
            const metaStore =
              applicationManager.getAppById(atprotoApplicationId)?.storeMeta ??
              useApplicationMetaStore(atprotoApplicationId)()

            metaStore?.$patch?.(state)
          }

          break
      }
    } catch (e) {
      console.warn('Invalid jetstream message', e)
    }
  }

  ws = new WebSocket(
    getJetstreamUrl(runtimeConfig.public.desktop.atprotoJetstream.host, actorDid)
  )
  ws.addEventListener('message', handleMessage)

  return () => {
    try {
      ws?.close()
    } catch {}
  }
}
