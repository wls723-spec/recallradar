export function SiteFooter() {
  return (
    <footer className="rr-footer">
      <div className="wrap rr-footer-in">
        <div>
          <p>
            RecallRadar is not a safety or legal determination. Official recall data can change — always open the official notice
            and verify the model, lot and remedy before you act.
          </p>
          <p style={{ marginTop: 8 }}>
            Data: U.S. CPSC SaferProducts.gov (U.S. Government work · public domain), openFDA enforcement reports, NHTSA recalls.
            Sample photographs: CPSC recall photographs. Not affiliated with CPSC, FDA or NHTSA.
          </p>
        </div>
        <div className="links">
          <a href="https://github.com/wls723-spec/recallradar" target="_blank" rel="noreferrer">
            GitHub
          </a>
          <a href="https://www.saferproducts.gov/" target="_blank" rel="noreferrer">
            SaferProducts.gov
          </a>
          <a href="https://open.fda.gov/apis/" target="_blank" rel="noreferrer">
            openFDA
          </a>
          <a href="https://www.nhtsa.gov/recalls" target="_blank" rel="noreferrer">
            NHTSA Recalls
          </a>
        </div>
      </div>
    </footer>
  );
}
