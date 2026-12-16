import Foundation

/** What a host's check for a release did. */
public enum HostedCheck: Equatable {
    /** The release base serves no new release, or gave no answer. */
    case unchanged
    /** A new release is downloaded, checked and set next, in this folder: the host swaps it in when it likes. */
    case ready(URL)
    /** The release the release base serves was refused, and why. */
    case refused(String)
    /** The release could not be downloaded. */
    case failed
}
