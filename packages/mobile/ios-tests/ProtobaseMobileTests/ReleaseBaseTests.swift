import XCTest
@testable import ProtobaseMobile

final class ReleaseBaseTests: XCTestCase {
    func testAcceptsHttpsAndLoopbackHttp() {
        for url in ["https://shop.example.com", "https://shop.example.com/app", "http://localhost:3000", "http://127.0.0.1", "http://[::1]:3000"] {
            XCTAssertTrue(ReleaseBase.isAllowed(url), url)
        }
    }

    func testRefusesEverythingElse() {
        for url in [nil, "", "http://shop.example.com", "http://localhost.example.com", "https://user@shop.example.com", "https://u:p@shop.example.com",
                    "https://shop.example.com?x=1", "https://shop.example.com#x", "file:///tmp/r", "https:///r", "/r", "ftp://shop.example.com"] {
            XCTAssertFalse(ReleaseBase.isAllowed(url), url ?? "nil")
        }
    }
}
