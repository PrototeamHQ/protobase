import XCTest
@testable import ProtobaseMobile

final class ReleaseOrderTests: XCTestCase {
    func testDownloadsOnlyAboveTheBuiltInFilesAndNotBelowTheHighest() {
        XCTAssertNoThrow(try ReleaseOrder.acceptDownload(5, builtIn: 4, highest: 5))
        XCTAssertThrowsError(try ReleaseOrder.acceptDownload(4, builtIn: 4, highest: ReleaseOrder.none))
        XCTAssertThrowsError(try ReleaseOrder.acceptDownload(5, builtIn: 4, highest: 6))
    }

    func testTakesANextBundleOnlyAboveTheRunningOneAndTheBuiltInFiles() {
        XCTAssertNoThrow(try ReleaseOrder.acceptNext(6, current: 5, builtIn: 4, highest: 6))
        XCTAssertThrowsError(try ReleaseOrder.acceptNext(5, current: 5, builtIn: 4, highest: 5))
        XCTAssertThrowsError(try ReleaseOrder.acceptNext(6, current: 5, builtIn: 4, highest: 7))
        XCTAssertThrowsError(try ReleaseOrder.acceptNext(4, current: 1, builtIn: 4, highest: 4))
    }

    func testReadsOnlyAnOrdersText() {
        XCTAssertEqual(ReleaseOrder.parse("1800000000000"), 1_800_000_000_000)
        for text in ["", "a", "1,0", "-1", " 1", "1 ", "9999999999999999999"] {
            XCTAssertNil(ReleaseOrder.parse(text), text)
        }
        XCTAssertNil(ReleaseOrder.parseBuiltIn("0"))
        XCTAssertNil(ReleaseOrder.parseBuiltIn(nil))
        XCTAssertEqual(ReleaseOrder.parseBuiltIn("1800000000000"), 1_800_000_000_000)
    }
}
