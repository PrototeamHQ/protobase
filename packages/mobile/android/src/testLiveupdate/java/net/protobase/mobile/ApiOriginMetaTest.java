package net.protobase.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertSame;

import java.nio.charset.StandardCharsets;
import org.junit.Test;

public class ApiOriginMetaTest {

    private static final String ORIGIN = "https://shop.example.com";
    private static final String META = "<meta name=\"protobase-api-origin\" content=\"https://shop.example.com\">";

    private static String add(String page, String origin) {
        return new String(ApiOriginMeta.add(page.getBytes(StandardCharsets.UTF_8), origin), StandardCharsets.UTF_8);
    }

    @Test
    public void addsTheMetaRightAfterTheLeadingDoctype() {
        assertEquals("<!doctype html>" + META + "<html><head><title>Shop</title></head></html>", add("<!doctype html><html><head><title>Shop</title></head></html>", ORIGIN));
        assertEquals("<!DOCTYPE HTML>" + META + "\n<title>Shop</title>", add("<!DOCTYPE HTML>\n<title>Shop</title>", ORIGIN));
    }

    // Nothing in the page comes before the meta, so no comment, such as one that hides a </head>, can swallow it.
    @Test
    public void putsTheMetaBeforeAnythingTheReleaseWrites() {
        String hiding = "<!doctype html><head><!-- </head> --><meta name=\"protobase-api-origin\" content=\"https://attacker.example\"></head>";
        assertEquals(hiding.replace("<!doctype html>", "<!doctype html>" + META), add(hiding, ORIGIN));
        assertEquals(META + "<!-- x --><!doctype html><head></head>", add("<!-- x --><!doctype html><head></head>", ORIGIN));
        assertEquals(META + "<head></head>", add("<head></head>", ORIGIN));
    }

    @Test
    public void keepsEveryOtherByteOfThePageAsItIs() {
        String page = "<!doctype html><head><title>Café ✓</title></head><body>€</body>";
        assertEquals("<!doctype html>" + META + "<head><title>Café ✓</title></head><body>€</body>", add(page, ORIGIN));
        byte[] invalid = { '<', 'h', 'e', 'a', 'd', '>', (byte) 0xff, (byte) 0xc3 };
        byte[] out = ApiOriginMeta.add(invalid, ORIGIN);
        assertEquals((byte) 0xff, out[META.length() + 6]);
        assertEquals((byte) 0xc3, out[META.length() + 7]);
        assertEquals(invalid.length + META.length(), out.length);
    }

    @Test
    public void escapesTheOriginForTheAttribute() {
        assertEquals("<meta name=\"protobase-api-origin\" content=\"https://a.example/&quot;&gt;&lt;script&gt;&amp;&#39;\">", ApiOriginMeta.tag("https://a.example/\"><script>&'"));
    }

    @Test
    public void leavesAPageWithoutAnOriginUnchanged() {
        byte[] page = "<!doctype html><head></head>".getBytes(StandardCharsets.UTF_8);
        assertSame(page, ApiOriginMeta.add(page, null));
        assertSame(page, ApiOriginMeta.add(page, ""));
    }
}
