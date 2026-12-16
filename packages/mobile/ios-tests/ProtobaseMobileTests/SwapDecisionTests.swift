import XCTest
@testable import ProtobaseMobile

/** The swap rules, as the shell's (swap-decision.test.ts). */
final class SwapDecisionTests: XCTestCase {
    func testTakesAReleaseTheAppDoesNotRun() {
        XCTAssertEqual(SwapDecision.take("b", current: "a", next: nil), "b")
        XCTAssertEqual(SwapDecision.take("b", current: nil, next: "a"), "b")
        XCTAssertEqual(SwapDecision.take("b", current: nil, next: nil), "b")
    }

    func testChangesNothingOtherwise() {
        XCTAssertNil(SwapDecision.take(nil, current: nil, next: nil))
        XCTAssertNil(SwapDecision.take(nil, current: "a", next: nil))
        XCTAssertNil(SwapDecision.take("b", current: "b", next: nil))
        XCTAssertNil(SwapDecision.take("b", current: nil, next: "b"))
    }
}
