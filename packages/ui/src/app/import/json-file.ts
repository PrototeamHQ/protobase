/** Whether the file is JSON, by its name's extension or its media type. */
export const isJsonFile = (file: File) => /\.json$/i.test(file.name) || file.type.split(';')[0]!.trim().toLowerCase() === 'application/json'
