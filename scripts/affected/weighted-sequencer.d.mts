import { BaseSequencer } from 'vitest/node'

export declare const splitByWeight: <T extends { moduleId: string }>(files: T[], shard: { index: number; count: number }, weightOf: (file: T) => number) => T[]

export declare class WeightedSequencer extends BaseSequencer {}
