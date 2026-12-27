package dz.anaserp.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BiometricSessionPolicyTest {
    @Test fun locksOnColdStartOrMissingTimestamp() {
        assertTrue(BiometricSessionPolicy.shouldRelock(0L, 10_000L))
    }

    @Test fun doesNotRelockInsideShortBackgroundWindow() {
        assertFalse(BiometricSessionPolicy.shouldRelock(10_000L, 39_999L))
    }

    @Test fun relocksAtThirtySeconds() {
        assertTrue(BiometricSessionPolicy.shouldRelock(10_000L, 40_000L))
    }

    @Test fun relocksIfClockMovesBackwardsOrTimeoutIsInvalid() {
        assertTrue(BiometricSessionPolicy.shouldRelock(10_000L, 9_000L))
        assertTrue(BiometricSessionPolicy.shouldRelock(10_000L, 11_000L, -1L))
    }
}


class ApprovedPrinterAddressTest {
 @Test fun refusesMissingOrMalformedApprovedMac() { assertEquals(null, resolveApprovedPrinterAddress(null, setOf("AA:BB:CC:DD:EE:FF"))); assertEquals(null, resolveApprovedPrinterAddress("Printer001", setOf("AA:BB:CC:DD:EE:FF"))) }
 @Test fun refusesMacNotInBondedDevices() { assertEquals(null, resolveApprovedPrinterAddress("11:22:33:44:55:66", setOf("AA:BB:CC:DD:EE:FF"))) }
 @Test fun acceptsOnlyExactApprovedBondedMac() { assertEquals("AA:BB:CC:DD:EE:FF", resolveApprovedPrinterAddress("aa:bb:cc:dd:ee:ff", setOf("AA:BB:CC:DD:EE:FF"))) }
}

class TrustedAppOriginPolicyTest {
    private val trustedHost = "anas-erp-staging-a25e1.web.app"

    @Test fun acceptsOnlyHttpsDefaultOrigin() {
        assertTrue(isTrustedAppOrigin("https", trustedHost, -1, trustedHost))
        assertTrue(isTrustedAppOrigin("https", trustedHost, 443, trustedHost))
        assertTrue(isTrustedAppOrigin("HTTPS", trustedHost.uppercase(), 443, trustedHost))
    }

    @Test fun rejectsWrongSchemeHostAndNonDefaultPort() {
        assertFalse(isTrustedAppOrigin("http", trustedHost, 80, trustedHost))
        assertFalse(isTrustedAppOrigin("https", "evil.example", 443, trustedHost))
        assertFalse(isTrustedAppOrigin("https", trustedHost, 4443, trustedHost))
        assertFalse(isTrustedAppOrigin(null, trustedHost, -1, trustedHost))
    }
}
