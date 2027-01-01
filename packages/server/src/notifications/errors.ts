/** A message that is not one `pushMessage` accepts: `field` names the part at fault, never its value. */
export class PushMessageError extends Error {
  constructor(readonly field: string) {
    super(`The notification is invalid: ${field}`)
  }
}

/** A send that is not one `checkedSend` accepts: `field` names the part at fault, never its value. */
export class NotificationSendError extends Error {
  constructor(readonly field: string) {
    super(`The notification cannot be sent: its ${field} is invalid`)
  }
}
