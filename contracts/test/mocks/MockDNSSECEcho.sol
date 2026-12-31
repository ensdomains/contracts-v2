// SPDX-License-Identifier: MIT
pragma solidity ^0.8.13;

import {DNSSEC} from "@ens/contracts/dnssec-oracle/DNSSEC.sol";
import {RRUtils} from "@ens/contracts/dnssec-oracle/RRUtils.sol";

/// @dev This DNSSEC impl returns the rrs supplied by the gateway, so each name can have
///      its own records. A set with the signature `0xbad0` is refused.
contract MockDNSSECEcho is DNSSEC {
    ////////////////////////////////////////////////////////////////////////
    // Errors
    ////////////////////////////////////////////////////////////////////////

    error InvalidProof();

    ////////////////////////////////////////////////////////////////////////
    // Implementation
    ////////////////////////////////////////////////////////////////////////

    function verifyRRSetAt(RRSetWithSignature[] memory input, uint256)
        public
        pure
        override
        returns (RRUtils.SignedSet[] memory sss)
    {
        RRSetWithSignature memory last = input[input.length - 1];
        if (keccak256(last.sig) == keccak256(hex"bad0"))
            revert InvalidProof();
        sss = new RRUtils.SignedSet[](1);
        sss[0].data = last.rrset;
    }
}
