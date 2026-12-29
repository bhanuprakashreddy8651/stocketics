-- The client's PAN card is the only KYC document. Aadhaar, bank proof, photo and agreement are no longer
-- asked for, and the address is optional because a PAN card does not show one.
-- The old columns stay so earlier records are kept.
begin;
do $$ declare src text := pg_get_functiondef('public.submit_onboarding_case(uuid)'::regprocedure); r text[];
begin
  foreach r slice 1 in array array[
    [$q$('PAN','PAN card'),('AADHAAR_FRONT','Aadhaar front'),('AADHAAR_BACK','Aadhaar back'),('BANK_PROOF','Bank proof')$q$, $q$('PAN','PAN card')$q$],
    [$q$case when c.aadhaar_last4 is null then 'Aadhaar last 4 digits' end,$q$, ''],
    [$q$case when c.dob is null then 'date of birth' end, case when c.address = '' then 'address' end,$q$, $q$case when c.dob is null then 'date of birth' end$q$],
    [$q$case when c.account_last4 is null then 'bank account last 4 digits' end, case when c.ifsc is null then 'IFSC' end$q$, '']
  ] loop
    if position(r[1] in src) = 0 then raise exception 'Unexpected definition of submit_onboarding_case: %', r[1]; end if;
    src := replace(src, r[1], r[2]);
  end loop;
  execute src;
end $$;
commit;
