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
    public void addsTheMetaBeforeTheHeadsEnd() {
        assertEquals("<!doctype html><html><head><title>Shop</title>" + META + "</head><body></body></html>", add("<!doctype html><html><head><title>Shop</title></head><body></body></html>", ORIGIN));
        // Only `</head>` spelled exactly so, as the server checks the page for: an earlier `</HEAD>`, as in a comment, is passed over.
        assertEquals("<head><!-- </HEAD> -->" + META + "</head>", add("<head><!-- </HEAD> --></head>", ORIGIN));
        assertEquals("<HEAD></HEAD>", add("<HEAD></HEAD>", ORIGIN));
    }

    @Test
    public void keepsEveryOtherByteOfThePageAsItIs() {
        String page = "<head><title>Café ✓</title></head><body>€</body>";
        assertEquals("<head><title>Café ✓</title>" + META + "</head><body>€</body>", add(page, ORIGIN));
        byte[] invalid = { '<', 'h', 'e', 'a', 'd', '>', (byte) 0xff, (byte) 0xc3, '<', '/', 'h', 'e', 'a', 'd', '>' };
        byte[] out = ApiOriginMeta.add(invalid, ORIGIN);
        assertEquals((byte) 0xff, out[6]);
        assertEquals((byte) 0xc3, out[7]);
        assertEquals(invalid.length + META.length(), out.length);
    }

    @Test
    public void escapesTheOriginForTheAttribute() {
        assertEquals("<meta name=\"protobase-api-origin\" content=\"https://a.example/&quot;&gt;&lt;script&gt;&amp;&#39;\">", ApiOriginMeta.tag("https://a.example/\"><script>&'"));
    }

    // A page never names its own origin: one that carries the meta gets the binary's too, and the page refuses two.
    @Test
    public void addsTheMetaToAPageThatCarriesOneAlready() {
        String own = "<meta name=\"protobase-api-origin\" content=\"https://other.example\">";
        assertEquals("<head>" + own + META + "</head>", add("<head>" + own + "</head>", ORIGIN));
    }

    @Test
    public void leavesAPageWithoutAHeadEndOrWithoutAnOriginUnchanged() {
        byte[] headless = "<html><body>no head end</body></html>".getBytes(StandardCharsets.UTF_8);
        assertSame(headless, ApiOriginMeta.add(headless, ORIGIN));
        byte[] page = "<head></head>".getBytes(StandardCharsets.UTF_8);
        assertSame(page, ApiOriginMeta.add(page, null));
        assertSame(page, ApiOriginMeta.add(page, ""));
    }
}
