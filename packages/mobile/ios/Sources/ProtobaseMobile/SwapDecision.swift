/**
 * What a check does with the release a release base serves, by the shell's rules (swap-decision.ts): the id of a
 * release to download and set next, or nil. A release that runs or runs next and no release change nothing.
 */
enum SwapDecision {
    static func take(_ id: String?, current: String?, next: String?) -> String? {
        guard let id, id != current, id != next else { return nil }
        return id
    }
}
