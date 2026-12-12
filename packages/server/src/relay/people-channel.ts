/** The channel every signed-in person's ticket lists, which a person's presence is published on. */
export const peopleChannel = 'people'

/**
 * The channel of an organization's presence, which the tickets of its members list while it has a channel that reaches
 * the whole organization: a presence change is published there once, without naming its members.
 */
export const organizationPeopleChannel = (organization: string) => `${peopleChannel}/${organization}`
