import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';
import { finalize, first } from 'rxjs/operators';
import { NgxSpinnerService } from 'ngx-spinner';
import { LoginService } from './login.service';
import { Country, Project, ProjectCurrency } from './login.model';
import { ToastrService } from 'ngx-toastr';
import Swal from 'sweetalert2';
@Component({
    selector: 'app-login',
    templateUrl: './login.component.html',
    styleUrls: ['./login.component.css']
  })
export class LoginComponent implements OnInit {
    form: FormGroup;
    loading = false;
    submitted = false;
    countries : Country[] = [];
    projects : Project[] = [];
    fieldTextType: boolean=false;
    loadingCountries = false;
    countriesFailed = false;
    loadingProjects = false;
    projectsFailed = false;
    year = new Date().getFullYear();
    private projectsRequest: Subscription;
    private readonly lastLoginKey = 'vd.login.last';
    public selectedProject : number = 0

    constructor(
        private formBuilder: FormBuilder,
        private router: Router,
        private loginService: LoginService,
        private spinner: NgxSpinnerService,
        private toastr: ToastrService
    ) { }

    ngOnInit() {
        this.form = this.formBuilder.group({
            username: ['', Validators.required],
            password: ['', Validators.required],
            country: ['', Validators.required],
            project: ['', Validators.required]
        });

        this.getProjectCountries();
    }

    toggleFieldTextType() {
        this.fieldTextType = !this.fieldTextType;
      }

    // convenience getter for easy access to form fields
    get f() { return this.form.controls; }

    onSubmit() {
        this.submitted = true;

        // stop here if form is invalid
        if (this.form.invalid) {
            return;
        }
        this.loading = true;
        //this.spinner.show();
        let projSeq = this.selectedProject;

        this.loginService.login(this.f.username.value, this.f.password.value, this.f.project.value)
            .pipe(first())
            .subscribe(resp => {
                this.loading = false;
                
                    if(resp.success)
                    {
                        this.loginService.getProjectCurrency(this.f.project.value).pipe(first())
                        .subscribe(data => {
                            if(data)
                            {
                               this.saveLastLogin();
                               this.router.navigate(['/dashboard']);
                            }
                            else
                            {
                                this.toastr.error('Please set project currency');                                
                            }
                        },
                        error => {
                            this.toastr.error('Error getting project currency:' + error);
                            this.loading = false;
                        }); 
                    }
                    else if(resp.vendanNotReady)
                    {
                        Swal.fire({
                            icon: 'warning',
                            title: 'Vendan not ready',
                            text: resp.message || 'Vendan is not ready for this project, please activate from Estimation.',
                            confirmButtonText: 'OK'
                        });
                    }
                    else
                    {                  
                        this.toastr.error(resp.message);
                        this.form.patchValue({
                            password: ''
                         });
                    }
                },
                error => {
                    this.toastr.error('Error :' + error);
                    this.loading = false;
                });
    }

    getProjectCountries()
    {
        this.loadingCountries = true;
        this.countriesFailed = false;
        this.loginService.getProjectCountries().pipe(finalize(() => this.loadingCountries = false))
        .subscribe(data => {
            this.countries = data || [];
            this.countriesFailed = !data;
            this.selectLastCountry();
        },
        () => this.countriesFailed = true);
    }

    // projectSeq: project to select once the list is loaded (last login)
    getProjects(projectSeq?: number)
    {
        // drop the answer of the previously selected country, if it is still on its way
        this.projectsRequest?.unsubscribe();

        this.projects = [];
        this.f.project.setValue('');
        this.projectsFailed = false;
        this.loadingProjects = true;

        this.projectsRequest = this.loginService.getProjects(+this.f.country.value)
        .subscribe(data => {
            this.loadingProjects = false;
            this.projects = data || [];
            // the API returns nothing (not an empty list) when the country's database gives an error
            this.projectsFailed = !data;
            if (projectSeq && this.projects.some(p => p.seq === projectSeq)) {
                this.f.project.setValue(projectSeq);
            }
        },
        () => {
            this.loadingProjects = false;
            this.projectsFailed = true;
        });
    }

    // Country and project of the last successful login, kept in this browser only
    private saveLastLogin()
    {
        try {
            localStorage.setItem(this.lastLoginKey, JSON.stringify({ country: +this.f.country.value, project: +this.f.project.value }));
        } catch { /* storage blocked: nothing to remember */ }
    }

    private selectLastCountry()
    {
        if (this.f.country.value) return;   // the user already selected one

        let last: { country: number, project: number } = null;
        try { last = JSON.parse(localStorage.getItem(this.lastLoginKey)); } catch { }

        const country = last && this.countries.find(c => c.dbSeq === last.country);
        if (country) {
            this.f.country.setValue(country.dbSeq);
            this.getProjects(last.project);
        }
    }

    get projectPlaceholder(): string {
        if (this.loadingProjects) return 'Loading projects...';
        if (!this.f.country.value) return 'Select country first';
        if (!this.projects.length && !this.projectsFailed) return 'No Vendan projects in this country';
        return 'Select project';
    }
}
