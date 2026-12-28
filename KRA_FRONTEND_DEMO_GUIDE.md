# Frontend KRA demo

Open the employee dashboard KYC screen. The embedded demo contains four fictional clients; no backend or KRA credentials are needed.

1. Select Ramesh Patel and Check KYC.
2. Confirm the synthetic details and select Send to manager.
3. Sign in to the manager dashboard in the same browser and at the same site address. Open KYC Review.
4. Select Ramesh Patel, confirm the review, then Approve application. Alternatively enter a correction note and return the case to the employee.
5. Expand Activity history to explain the steps. Start a new review retains the demo history.

Pooja Sharma demonstrates missing address confirmation. Demo Client and Vikramaditya Rao demonstrate blocked paths. All records are fictional and the local demo never changes real client records, KRA results, payments or service access.

Storage is localStorage, scoped to this browser and site address. It supports switching accounts and same-origin tabs, but does not sync between devices. This is presentation state, not an authoritative approval or audit system. Clearing browser storage removes it.

The older backend workspace remains available independently but is not required for this frontend demo.

The manager page opens on KYC Review. Client Applications and Document Reviews have separate tabs. Correction notes are under Request a correction; restarting is under More options. A single preview notice identifies simulated verification.
