import { Fragment } from 'react'

// Parts between `**` are bold: `You are a guest of **Acme**.` An unpaired `**` stays as it was written.
const parts = (line: string) => {
  const pieces = line.split('**')
  if (pieces.length % 2 === 0) return [line]
  return pieces.map((piece, index) => (index % 2 === 1 ? <strong key={index}>{piece}</strong> : <Fragment key={index}>{piece}</Fragment>))
}

/** A sign-in notice's text: one paragraph per line, its parts between `**` in bold. */
export const NoticeText = ({ text }: { text: string }) => (
  <>
    {text.split('\n').map((line, index) => (
      <p key={index}>{parts(line)}</p>
    ))}
  </>
)
