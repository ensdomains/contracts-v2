// SPDX-License-Identifier: MIT
pragma solidity ^0.8.13;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

contract MockAccessControl is AccessControl {
    constructor(address account) {
        _grantRole(DEFAULT_ADMIN_ROLE, account);
    }
}
