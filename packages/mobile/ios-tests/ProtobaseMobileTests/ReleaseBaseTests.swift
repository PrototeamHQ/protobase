import XCTest
@testable import ProtobaseMobile

final class ReleaseBaseTests: XCTestCase {
    func testAcceptsHttpsAndLoopbackHttp() {
        for url in ["https://api.example.com/api/mobile", "https://protobase-shell.pages.dev", "http://localhost:4000/api/mobile", "http://127.0.0.1/r", "http://[::1]:3000/r"] {
            XCTAssertTrue(ReleaseBase.isAllowed(url), url)
        }
    }

    func testRefusesEverythingElse() {
        for url in [nil, "", "http://api.example.com/r", "http://localhost.example.com/r", "https://user@api.example.com/r", "https://u:p@api.example.com/r",
                    "https://api.example.com/r?x=1", "https://api.example.com/r#x", "file:///tmp/r", "https:///r", "/r", "ftp://api.example.com/r"] {
            XCTAssertFalse(ReleaseBase.isAllowed(url), url ?? "nil")
        }
    }
}
