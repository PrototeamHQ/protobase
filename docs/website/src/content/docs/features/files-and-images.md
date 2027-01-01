---
title: Files and images
description: Uploaded files and images, with allowed types and sizes, storage on disk or in a bucket, resized copies, viewers and signed downloads.
---

- [File fields](/reference/files/#what-the-column-holds): A text column holds an uploaded file, with limits on type and size.
- [File uploads in forms](/reference/files/#in-forms): Forms upload a dropped or chosen file at once with a progress bar, and replace or remove it; tables show its name and a thumbnail.
- [A file a page form sends on](/reference/blocks/#in-a-pages-form): A form reads a picked file for a preview, again for each sheet chosen, and sends it on once the record it makes exists, such as a spreadsheet for a new app.
- [A file that did not go, in your words](/reference/blocks/#in-a-pages-form): When a form's file does not go once the record is made, the form can say so in the app's words with a link to what was made.
- [Camera capture](/reference/files/#camera-capture): File fields can open the camera directly on phones and tablets with `.capture()`, so a photo is taken and attached in one step.
- [Signing on the screen](/reference/files/#signing-on-the-screen): A file field with `.signature()` is signed on the screen with a finger, a pen or the mouse, and stores the drawing as an image.
- [File storage](/reference/files/#providers): Files are kept on disk, or in a bucket of your own.
- [S3-compatible buckets](/reference/files/#s3-compatible-buckets): Files are kept in any bucket that speaks the S3 API, when the app runs on Bun.
- [Files from a seed](/reference/files/#writing-files-from-a-seed): A seed or another script writes files into the app's providers, read from its config and environment as the server reads them.
- [Type detection](/reference/files/#how-the-type-is-decided): An upload's type is decided from its content, and a disguised file is refused.
- [Your own types](/reference/files/#your-own-types): An app names its own media types and their extensions, and files with them are stored and served as those types.
- [File viewers](/reference/files/#viewers): A file of a type the app shows, such as a PDF, an image or Markdown, opens in the app instead of downloading, and a file field can open its files in a frame element of the app's own.
- [HTML file viewer](/reference/files/#html-files): Uploaded HTML files open in place in a sandboxed frame, with their images, videos and links resolved to the files stored beside them on the same record.
- [Files one at a time on a focus page](/reference/blocks/#focus-pages): A record's focus page shows the files of its related records one at a time in their viewers, with a switcher of real links, verdicts from the bar on the file shown, and a move to the next file to review.
- [Sibling files](/reference/files/#sibling-files): A file field names the relations its viewer finds sibling files through, nearest first, such as a go's files before its task's, and a file's frame gets the same siblings, which it links to and reads by name.
- [File frames by media type](/reference/frames/#a-field-or-a-file): A file field's frame opens only the media types it names, the others opening in Protobase's own viewers.
- [Image, PDF and Markdown viewers](/reference/files/#image-pdf-and-markdown-viewers): Stored images, PDF files and Markdown files open in the app with Protobase's own viewers, loaded only when such a file opens.
- [Signed downloads](/reference/files/#downloads): Private files open through short-lived links that stop working once the record no longer holds the file.
- [Type and size fields](/reference/files/#type-and-size-fields): Each file's media type and size are kept in columns of their own, for lists and aggregate queries, and serving reads the type from there.
- [Derived fields](/reference/files/#derived-fields): Width, height, size and type of each upload are written to other fields.
- [Image variants and placeholders](/reference/files/#image-variants-and-placeholders): Resized copies of each JPEG, PNG, WebP, AVIF, GIF or TIFF image uploaded once a field declares them, and a blurred placeholder while it loads.
- [External URLs](/reference/files/#external-urls): A file field can hold a link to a file on another site.
- [Image referrers](/reference/files/#image-referrers): Images from other sites load without telling them which page showed them.
- [File cleanup](/reference/files/#deleting-files): Replaced and cleared files are deleted later on a schedule, so a database restore still finds its files.
