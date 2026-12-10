from django.urls import path

from . import template_views as v

urlpatterns = [
    path('template/', v.ContractTemplateView.as_view()),
    path('template/preview/', v.ContractTemplatePreviewView.as_view()),
    path('template/<str:action>/', v.ContractTemplateReviewView.as_view()),
]
