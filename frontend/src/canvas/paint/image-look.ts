import { useStore, type NodeProps } from '@xyflow/react'
import { useMemo } from 'react'
import { useFull } from '@/canvas/detail'
import { copyWidth } from '@/canvas/images'
import type { ImageNode } from '@/canvas/types'
import { useUpload } from '@/canvas/uploads'
import { useReducedMotion } from '@/lib/motion'

/** Another copy is loaded in HTML, so a step of the zoom that needs one asks for a new picture. */
export function useImageLook({ id, data, width }: NodeProps<ImageNode>) {
  const near = useFull(id, true) ?? true
  const copy = useStore((state) =>
    copyWidth(width ?? data.w, state.transform[2], window.devicePixelRatio || 1),
  )
  return useMemo(() => ({ near, copy: near ? copy : 0 }), [near, near ? copy : 0]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** One that moves, or has something to say of its upload, is not a still picture. */
export function useImageTalks(id: string, data: ImageNode['data']) {
  const upload = useUpload(id)
  const calm = useReducedMotion()
  return Boolean(upload || (data.moving && !calm) || (!data.file && !data.sticker))
}
