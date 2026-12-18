import XCTest
@testable import ProtobaseMobile

final class DownloadBudgetTests: XCTestCase {
    func testTakesItsLimitEvenUnderConcurrentCalls() {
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
