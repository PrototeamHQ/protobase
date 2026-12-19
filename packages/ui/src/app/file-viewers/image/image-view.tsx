import { useState } from 'react'
import { Button } from '../../../primitives/button'
import type { FileViewerProps } from '../file-viewer'
import { text } from '../messages'

type Dimensions = { width: number; height: number }

/**
 * Protobase's viewer for images: the file drawn to fit the page, or at its actual size; an image the browser cannot draw
 * throws, so the viewer page offers the download.
 */
export const ImageView = ({ file }: FileViewerProps) => {
  const [dimensions, setDimensions] = useState<Dimensions>()
  const [failed, setFailed] = useState(false)
  const [atActualSize, setAtActualSize] = useState(false)
  if (failed) throw new Error(`The image ${file.name} could not be drawn`)
  const image = (
    <img
      src={file.url}
      alt={file.name}
      decoding="async"
      className={atActualSize ? 'block max-w-none' : 'mx-auto block h-auto max-h-[75dvh] w-auto max-w-full'}
      onLoad={(event) => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
      onError={() => setFailed(true)}
    />
  )
  return (
    <figure className="m-0 flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
        {/* The image's own size in pixels, written without grouping */}
        <span>{dimensions && text('imageDimensions', { width: String(dimensions.width), height: String(dimensions.height) })}</span>
        <Button size="sm" aria-pressed={atActualSize} disabled={!dimensions} onClick={() => setAtActualSize(!atActualSize)}>
          {text('actualSize')}
        </Button>
      </div>
      {/* At actual size the image may be wider than the page, which does not scroll sideways, so this box scrolls it alone */}
      {atActualSize ? <div className="max-h-[75dvh] overflow-auto">{image}</div> : image}
    </figure>
  )
}
