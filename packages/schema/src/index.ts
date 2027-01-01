/**
 * Resources, fields, views and access rules: what a Protobase config declares, and the models the server, the client and
 * the admin app read from it. A config builds them with {@link resource} and {@link f} ([Data config](docs/website/src/content/docs/reference/data-config.mdx)),
 * {@link view} and {@link l} ([UI config](docs/website/src/content/docs/reference/ui-config.mdx)), and {@link defineRoles} and {@link rule}
 * ([Access](docs/website/src/content/docs/reference/access.mdx)). It runs anywhere, the browser included, and imports no other
 * `@protobase` package.
 *
 * @packageDocumentation
 */
export type {
  FieldType,
  FieldModel,
  FileFieldModel,
  ResourceModel,
  EventModel,
  EventOperation,
  SearchMatch,
  SortSpec,
  KeyValue,
  AppAddress,
  FilterLayout,
  MapView,
  CalendarView,
  TimelineView,
  ListQuery,
  FieldFormat,
  FieldViewModel,
  FieldChangeRule,
  RelationChoicesModel,
  FieldWidgetModel,
  BadgeShape,
  ListModel,
  ListDragModel,
  BoardCallsModel,
  BoardDragModel,
  CheckModel,
  PositionAfterModel,
  ParentAccess,
  ParentModel,
  NamedParentModel,
  RelatedColumnModel,
  ListDisplayModel,
  CardPhotosModel,
  CardFavoriteModel,
  SaveSearchModel,
  ExportModel,
  CreateModel,
  RecordPageModel,
  ConversationPageModel,
  ReadPositionModel,
  NotificationSettingModel,
  MentionGroupsModel,
  MentionGroupModel,
  UnreadsModel,
  ReactionsModel,
  AttachmentsModel,
  MessageCardsModel,
  ConversationThreadModel,
  SearchesOfModel,
  SignInPromptModel,
  SignInViewModel,
  JsonValue,
  DatePreset,
  FilterWidgetModel,
  LayoutItemModel,
  SectionPresentation,
  RelatedPresentation,
  RelatedModel,
  RecordLinesModel,
  RowButtonChoice,
  RowButtonModel,
  SectionModel,
  GroupModel,
  TabModel,
  TabItemModel,
  GroupItemModel,
  MapSectionModel,
  RecordChartModel,
  RecordChartRange,
  RecordTrendModel,
  GalleryModel,
  HistorySectionModel,
  CommentsSectionModel,
  ThreadSectionModel,
  RecordToolCallsModel,
  ToolCallFields,
  ComposerSectionModel,
  BlocksSectionModel,
  BlockElementModel,
  ChartRange,
  ChartGranularity,
  ChartModel,
  GroupChartModel,
  PeriodChartModel,
  SaveFeedback,
  PageWidth,
  RecordMode,
  HelpWhen,
  ShowWhen,
  RecordWhen,
  ActionModel,
  StepUpWording,
  ActionRun,
  FlowStep,
  DialogButton,
  DialogButtonLine,
  ActionInputKind,
  ActionInputModel,
  ViewModel,
  SearchResultModel,
  TitleFromModel,
  NamedListModel,
  NavModel,
  NavMarksModel,
  NavRecentModel,
  NavStartModel,
  StatusTone,
  UserMenuItemModel,
  UserMenuModel,
  BottomBarItemModel,
  BottomBarModel,
  Span,
  FieldPath,
  DurationUnit,
  DurationLiteral,
  Literal,
  NowValue,
  RowValue,
  FilterValue,
  CompareOp,
  FilterOf,
  FilterExpr,
  RelatedFilter,
  ReaderFilter,
  ReaderName,
  CheckedFilter,
  FilterErrorCode,
  FilterError,
  OrderByItem,
} from './model'
export type { CardGridModel } from './card-grid'
export { f } from './fields'
export { maxJsonDepth } from './fields/json-depth'
export { argumentsSchema, type ArgumentSpec, type ArgumentsSpec, type ArgumentType } from './job-arguments'
export type { Rollup, RollupCount, RollupFn, RollupSource, RollupValue } from './computed/rollup'
export type { Lookup } from './lookup/lookup'
export type { BucketEvery, BucketMeasure, BucketsModel } from './buckets/buckets-model'
export type { BucketFields, BucketMeasuresInput, BucketsSpec } from './buckets/buckets'
export type { DerivedModel, DerivedTarget } from './derived/derived-model'
export { effect, type EffectOptions, type EffectRecord, type EffectResource, type EffectSpec, type EachSpec } from './effects/effect'
export type { Effect, EffectChange, EffectContext, EffectResult } from './effects/effect-types'
export type { EffectModel } from './effects/effect-model'
export { syncSource } from './sync/sync-source'
export type { SyncPeople, SyncUser } from './sync/people-types'
export type { SyncChange, SyncConflict, SyncCreation, SyncPush, SyncRefusal } from './sync/push-types'
export type { SyncAsk, SyncPosition, SyncQuery, SyncRequest, SyncRow } from './sync/request-types'
export type { SyncDefinition, SyncModel, SyncRule, SyncSource, SyncSourceOptions, SyncSpec } from './sync/sync-types'
export type { ReaderCaller, ReaderCompute, ReaderContext, ReaderDefinition, ReaderSpec } from './reader/reader-types'
export type { ComputedReveal, RevealCaller } from './computed/computed-reveal'
export { extendResource, type ResourceExtension, type ResourceExtensionOptions } from './resource-extension'
export { resource, type ResourceBuilder, type DerivedSpec, type SearchRef, type SearchRefs, type TenantOptions, type Validator } from './resource'
export type { EventActor, EventContext, EventMatch, EventSpec, EventHelpers, CreatedOptions, UpdatedOptions, DeletedOptions, UndeletedOptions } from './events/event-helpers'
export { isRecordCondition } from './record-when'
export { view, type ViewBuilder, type FieldViews } from './view'
export { membersReader, membersRule } from './record-page'
export type { FieldView } from './view-field'
export type { ListColumn } from './view-columns'
export type { ChartInput, GroupChartInput, PeriodChartInput } from './view-chart'
export { formTemplate, type FormTarget, type FormTemplateDefinition, type FormTemplateInput, type FormTemplateModel } from './form-template'
export { fieldRef, type FieldRefValue } from './field-ref'
export { enumLabel } from './enum-label'
export { badgeTones, isBadgeTone, type BadgeTone } from './badge-tones'
export { userMenu, type UserMenuSource } from './user-menu'
export { bottomBar, maxBottomBarItems, type BottomBarSource } from './bottom-bar'
export { bottomBarErrors, type BottomBarNames } from './bottom-bar-errors'
export { layout as l, type BlockActions } from './layout'
export { fitsKeyType, keyTypes } from './keys'
export { accountPageName, accountPath, addressWords, appPath, isOwnPagePath, ownPagesSegment, readAppPath, recordWords } from './app-address'
export { formSource, type FormAccess, type FormAsked, type FormsAsked, type ListedForm, type FormSource, type FormSourceInput, type FormTools, type HeldFile, type SourcedForm } from './form-source'
export { formPath, formRoute, readFormAddress, readRecordText, recordText, type FormAddress, type ReadFormAddress, type RecordAddress } from './form-address'
export { authorizeLink, authorizeRoute } from './authorize-address'
export { connectParams, connectPath, connectRoute, readConnectAddress, type ConnectAddress } from './connect-address'
export { readSignInAddress, signInParams, signInPath, signInRoute, signInSteps, type SignInAddress, type SignInStep } from './sign-in-address'
export type { KeyType } from './keys'
export type { InferRecord, RecordKey, RecordOf, KeyOf, KeyRefs, Access, Issue } from './resource-types'
export { FieldIssue, type FileTaker, type PrepareContext, type PrepareSession, type Preparer } from './prepare'
export type { Ref, Refs, FieldRefs, FieldsInput } from './refs'
export type { Field, AnyField, FieldMeta, FieldTypeDef, Constraint } from './field'
export { encrypted, type Encrypted } from './encrypted-value'
export type { RelationField } from './relation-field'
export type { FileField } from './file-field'
export { imageFormats, type FileProcessor, type FileProcessorInput, type ImageFormat, type ImageVariant, type ImageVariantOptions, type FileOptions } from './files/file-options'
export {
  parseFilter,
  checkFilter,
  printFilter,
  parseOrderBy,
  printOrderBy,
  checkOrderBy,
  where,
  createWhere,
  evaluateFilter,
  fillReader,
  readerName,
  readerNames,
  readerPrefix,
  sessionPrefix,
  sampleReader,
} from './filter'
export type { ReaderValues, SessionFactValue } from './filter'
export type { CheckOptions, EvaluateOptions, FilterLimits, FilterParse, CheckResult, OrderByParse, OrderByCheck } from './filter'
export {
  defineRoles,
  anonymousRole,
  byRole,
  rule,
  pickView,
  resolveAccess,
  checkRecord,
  fieldsUsedBy,
  accessWarnings,
  restrictModel,
} from './access'
export type {
  Roles,
  RolesOptions,
  RoleEntry,
  RoleLimit,
  HeldCapability,
  CapabilityLimit,
  Rule,
  ActionCapability,
  AllOrganizationsCapability,
  Capability,
  CapabilityAction,
  CapabilityScope,
  ExactCapability,
  Grant,
  AccessSource,
  ResolveOptions,
  ResolvedAccess,
  RowFilterOperation,
  AccessAction,
  AccessContext,
  AccessFn,
  AccessResult,
  AccessUser,
  FieldAccess,
  FieldRule,
  WithoutOrganizationRule,
} from './access'
export type {
  AssistantTone,
  AssistantAction,
  AssistantStepState,
  AssistantStep,
  AssistantDiff,
  AssistantTextPart,
  AssistantTablePart,
  AssistantCardPart,
  AssistantWidgetPart,
  AssistantPart,
  AssistantMessage,
  AssistantState,
  AssistantEvent,
  AssistantMessageRequest,
  AssistantActionRequest,
} from './assistant/protocol'
export { cellKind, isEmptyFileCell, type CellKind, type FileCell, type FileDate, type FileJson } from './user-tables/cell-kind'
export { columnTypeReader, inferColumnType, maxShortText, minWholeDigits, widerFieldTypes, type ColumnType, type ColumnTypeReader, type DecimalType } from './user-tables/column-type'
export { fieldNamesOf, tableNameOf } from './user-tables/column-names'
export { userTableNameIssue, type UserTableFieldType, type UserTableNameIssue } from './user-tables/names'
