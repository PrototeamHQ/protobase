// `@protobase/documents`: documents drawn for one record, such as an invoice's PDF, declared as layouts. A config's
// document is `document(name, <Document resource>...</Document>)`, written with `/** @jsxImportSource @protobase/layout */`;
// the app lists `@protobase/documents/server` in `documents.renderers`, which draws it with React PDF.
export { document } from './document'
export { documentProblems } from './check-document'
export { Box, Column, Document, Page, PageNumber, Row, Text, Watermark } from './blocks'
export type { BoxProps, DocumentProps, FontSource, PageNumberProps, PageProps, Style, StyleNames, StyleSheet, TextProps, WatermarkProps } from './blocks'
/** The layout blocks a document reads records, shows parts and writes values with, each drawing no element of its own. */
export { DateField, DateRangeField, Match, NumberField, RecordCard, RecordsIterator, ReferenceField, ReferenceManyField, Show, Switch, TextField } from '@protobase/layout'
