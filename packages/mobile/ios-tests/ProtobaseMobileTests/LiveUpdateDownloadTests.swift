import XCTest
@testable import ProtobaseMobile

final class LiveUpdateDownloadTests: XCTestCase {
    private let base = "https://api.example.com/api/mobile"

    func testTakesTheReleaseOfTheReleaseBaseByItsStatementsAddress() {
        XCTAssertTrue(LiveUpdateDownload.accepts(["artifactType": "manifest", "url": base + "/release.json"], releaseBase: base))
        // A caller's bundle id, checksum and key change nothing.
        XCTAssertTrue(LiveUpdateDownload.accepts(["artifactType": "manifest", "url": base + "/release.json", "bundleId": "../x", "publicKey": "attacker", "checksum": "attacker"], releaseBase: base))
    }

    func testRefusesAnotherUrlTypeOrMissingInput() {
        for url: Any in ["https://attacker.example/api/mobile/release.json", base + "/release.json?t=1", base + "/release.json/", base + "/releases/b1", base + "//release.json",
                         base + "/x/../release.json", "http://api.example.com/api/mobile/release.json", 1] {
            XCTAssertFalse(LiveUpdateDownload.accepts(["artifactType": "manifest", "url": url], releaseBase: base), "\(url)")
        }
        XCTAssertFalse(LiveUpdateDownload.accepts(["artifactType": "zip", "url": base + "/release.json"], releaseBase: base))
        XCTAssertFalse(LiveUpdateDownload.accepts(["url": base + "/release.json"], releaseBase: base))
        XCTAssertFalse(LiveUpdateDownload.accepts(["artifactType": "manifest"], releaseBase: base))
    }

    func testBudgetTakesItsLimitEvenUnderConcurrentCalls() {
        let budget = DownloadBudget(limit: 3)
        let taken = NSLock()
        var count = 0
        DispatchQueue.concurrentPerform(iterations: 100) { _ in
            guard budget.take() else { return }
            taken.lock()
            count += 1
            taken.unlock()
        }
        XCTAssertEqual(count, 3)
        XCTAssertFalse(budget.take())
    }
}
